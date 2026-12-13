import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { applyLibrary, scanLibrary, undoLibrary } from '../src/library.mjs';
import { initAcm } from '../src/profiles.mjs';
import { parseToml } from '../src/toml-lite.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const sb = makeSandbox();
const node = process.execPath.replace(/\\/g, '\\\\');
// Codex: one healthy server (with Codex-only settings), one whose program is gone, one web server,
// one that only works inside the Codex desktop app; plus a Codex-only skill and an ~/.agents skill.
writeFileSync(join(sb.codexBase, 'config.toml'), `model = "gpt-x"

[mcp_servers.jira]
command = "jira-mcp"

[mcp_servers.tools]
command = "${node}"
args = ["server.js", "--port", 3]
startup_timeout_sec = 90

[mcp_servers.tools.env]
API_URL = "http://localhost"

[mcp_servers.figma]
url = "https://mcp.example.com/mcp"

[mcp_servers.node_repl]
command = 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.0_x64\\node_repl.exe'
`);
mkdirSync(join(sb.codexBase, 'skills', 'cx-skill'), { recursive: true });
writeFileSync(join(sb.codexBase, 'skills', 'cx-skill', 'SKILL.md'), '---\nname: cx-skill\ndescription: Codex only skill\n---\nbody');
mkdirSync(join(sb.env.ACM_AGENTS_SKILLS, 'shared-skill'), { recursive: true });
writeFileSync(join(sb.env.ACM_AGENTS_SKILLS, 'shared-skill', 'SKILL.md'), '---\nname: shared-skill\ndescription: >\n  folded\n  description\n---\n');
const cfg = initAcm({ log: silent });

test('the small TOML reader understands the config.toml shapes Codex writes', () => {
  const t = parseToml(`a = 1\n[x.y]\nb = 'C:\\\\p'\nc = ["1", "2",\n  "3"] # note\nd = { e = true, "f g" = "h" }\n[[arr]]\nk = "v\\"q"\n`);
  assert.equal(t.a, 1);
  assert.equal(t.x.y.b, 'C:\\\\p');
  assert.deepEqual(t.x.y.c, ['1', '2', '3']);
  assert.deepEqual(t.x.y.d, { e: true, 'f g': 'h' });
  assert.equal(t.arr[0].k, 'v"q');
});

test('scan finds what each platform lacks and flags what needs reinstalling', () => {
  const r = scanLibrary(cfg);
  const skill = (n) => r.skills.find((s) => s.name === n);
  const mcp = (n) => r.mcp.find((s) => s.name === n);
  assert.deepEqual(skill('cx-skill').missing, ['claude']);
  assert.deepEqual(skill('shared-skill').missing, ['claude']); // Codex reads ~/.agents/skills itself
  assert.equal(skill('shared-skill').description, 'folded description');
  assert.deepEqual(skill('my-skill').missing, ['codex']);
  assert.ok(skill('my-skill').problems.some((p) => p.level === 'warn')); // no description
  assert.equal(mcp('tools').canShare, true);
  assert.deepEqual(mcp('tools').missing, ['claude']);
  assert.equal(mcp('jira').canShare, false);
  assert.ok(mcp('jira').problems.some((p) => p.level === 'error' && p.text.includes('jira-mcp')));
  assert.ok(mcp('mine').problems.some((p) => p.level === 'error')); // Claude's my-mcp is not installed
  assert.ok(mcp('figma').problems.some((p) => p.level === 'action'));
  assert.equal(mcp('node_repl').canShare, false);
  assert.ok(mcp('node_repl').problems.some((p) => p.level === 'skip'));
});

test('apply links skills and adds healthy MCP servers everywhere; undo removes only that', () => {
  const r = applyLibrary(cfg);
  assert.deepEqual(r.failed, []);
  assert.ok(existsSync(join(sb.claudeBase, 'skills', 'cx-skill', 'SKILL.md')));
  assert.ok(existsSync(join(sb.claudeBase, 'skills', 'shared-skill', 'SKILL.md')));
  assert.ok(existsSync(join(sb.codexBase, 'skills', 'my-skill', 'SKILL.md')));
  const claudeJson = JSON.parse(readFileSync(sb.env.ACM_CLAUDE_GLOBAL_JSON, 'utf8'));
  assert.equal(claudeJson.mcpServers.tools.env.API_URL, 'http://localhost');
  assert.ok(claudeJson.mcpServers.figma);
  assert.equal(claudeJson.mcpServers.jira, undefined);
  assert.equal(claudeJson.mcpServers.node_repl, undefined);
  assert.ok(r.warnings.some((w) => w.name === 'jira'));
  // nothing left to share, and a second run changes nothing
  assert.equal(scanLibrary(cfg).counts.toShare, 0);
  assert.equal(applyLibrary(cfg).skills.length, 0);
  // Codex keeps its own definitions untouched (no duplicate table)
  const toml = readFileSync(join(sb.codexBase, 'config.toml'), 'utf8');
  assert.equal(toml.match(/\[mcp_servers\.tools\]/g).length, 1);

  const u = undoLibrary(cfg);
  assert.equal(u.skills, 3);
  assert.ok(!existsSync(join(sb.claudeBase, 'skills', 'cx-skill')));
  assert.ok(existsSync(join(sb.codexBase, 'skills', 'cx-skill', 'SKILL.md'))); // the original stays
  assert.equal(JSON.parse(readFileSync(sb.env.ACM_CLAUDE_GLOBAL_JSON, 'utf8')).mcpServers.tools, undefined);
  assert.ok(JSON.parse(readFileSync(sb.env.ACM_CLAUDE_GLOBAL_JSON, 'utf8')).mcpServers.mine); // the user's own stays
});

test('an MCP removed after sharing stays removed when sharing runs again', async () => {
  const { removeServer } = await import('../src/mcp.mjs');
  const { requireConfig } = await import('../src/config.mjs');
  applyLibrary(cfg);
  const c = requireConfig();
  removeServer(c, 'tools');
  const { syncAll } = await import('../src/mcp.mjs');
  syncAll(c);
  applyLibrary(requireConfig());
  assert.equal(JSON.parse(readFileSync(sb.env.ACM_CLAUDE_GLOBAL_JSON, 'utf8')).mcpServers.tools, undefined);
  assert.equal(scanLibrary(requireConfig()).mcp.find((m) => m.name === 'tools').ignored, true);
});
