/*
 * The history of one project, for the folder you carry to another computer yourself: its chats with their files, its
 * name, and the sessions Claude Code, Codex and Gemini recorded there, in <project>/.acvx/. On the other computer you
 * add the folder, and ACVX offers to take them in: the old path becomes the one the folder has there.
 *
 * It holds your conversations, so it never goes into the project's git (.acvx/.gitignore), and it can come from
 * somebody else with the project: taking it in brings text, never what an agent may do or what runs by itself
 * (importPack `only`), and nothing outside this project.
 */
import { existsSync, lstatSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { listChats } from './chats.mjs';
import { ensureDir } from './fsx.mjs';
import { transcriptExists } from './history/parse.mjs';
import { claudeDirName, cleanRoot, claudePlace, foldersBefore, movesOf, remapPath, winLike, within } from './path-map.mjs';
import { normCwd, readMeta } from './projects.mjs';
import { indexPath, openHubIndex } from './sessions.mjs';
import { importPack, markPack } from './take-in.mjs';
import { CARRIED, FORMAT, PACK_EXT, VERSION, claudeShare, doubtEntries, exportPack, inspectPack, walk } from './transfer.mjs';

export const PACK_DIR = '.acvx';
export const packFile = (folder) => join(folder, PACK_DIR, `lich-su${PACK_EXT}`);

const entry = (name, file) => { const st = statSync(file); return { name, file, size: st.size, mtimeMs: st.mtimeMs }; };

const chatsIn = (cfg, folder) => listChats(cfg).filter((c) => within(c.cwd, cleanRoot(folder)));

/** What would go: { entries, manifest }, like planExport's for everything. */
export function planProject(cfg, folder) {
  const root = cleanRoot(folder);
  const hub = cfg.hub;
  const entries = [];
  const counts = { chats: 0, attachments: 0, trash: 0, claude: 0, codex: 0, gemini: 0 };
  const chats = chatsIn(cfg, folder);
  for (const { id } of chats) {
    // the .json before the .jsonl: import decides on the chat before its transcript
    for (const ext of ['json', 'jsonl']) { const f = join(hub, 'chats', `${id}.${ext}`); if (existsSync(f)) entries.push(entry(`acm/chats/${id}.${ext}`, f)); }
    const files = walk(join(hub, 'attachments', id), `acm/attachments/${id}`, []);
    entries.push(...files);
    counts.attachments += files.length;
  }
  entries.push(...doubtEntries(cfg, chats.map((c) => c.id)));
  counts.chats = chats.length;

  const { groups } = readMeta(cfg);
  const inside = (key) => within(key, normCwd(root));
  const meta = { groups: Object.fromEntries(Object.entries(groups).filter(([k]) => inside(k)).map(([k, g]) => [k, { ...(g?.name ? { name: g.name } : {}), ...(g?.cwd ? { added: true, cwd: g.cwd } : {}) }])) };
  entries.unshift({ name: 'acm/projects.json', data: Buffer.from(JSON.stringify(meta)), size: 0 });

  // Claude Code: whole folders, with their memory and what its helpers wrote. Only those named like this one are
  // looked into: there can be thousands
  const projects = join(hub, 'claude', 'projects');
  const head = claudeDirName(root).toLowerCase();
  const claudeDirs = {};
  const own = claudeDirName(root); // D:\a.b and D:\a-b have the same name there
  const dirs = existsSync(projects) ? readdirSync(projects, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
  for (const d of dirs.filter((name) => name.toLowerCase().startsWith(head))) {
    const place = (cwd) => claudePlace(movesOf(hub), d, cwd);
    const share = claudeShare(join(projects, d), (cwd) => within(place(cwd), root));
    if (share.cwd) claudeDirs[d] = place(share.cwd);
    else if (d === own && !share.others) claudeDirs[d] = root; // only a memory in it
  }
  // one that also holds another project's sessions: only this one's are given away, and not the notes, which may be the other's
  const claude = Object.keys(claudeDirs).flatMap((d) => {
    const { ids, others } = claudeShare(join(projects, d), (cwd) => within(claudePlace(movesOf(hub), d, cwd), root));
    return walk(join(projects, d), `native/claude/projects/${d}`, []).filter((e) => !others || ids.includes(e.name.split('/')[4].replace(/\.jsonl$/, '')));
  }).filter((e) => CARRIED.test(e.name));
  counts.claude = claude.filter((e) => /^[^/]+\/[^/]+\/[^/]+\/[^/]+\/[^/]+\.jsonl$/.test(e.name)).length;
  entries.push(...claude);

  // the others keep all projects together: by what the index knows of this one, and by its chats
  const ids = new Set(chats.flatMap((c) => [c.imported?.id, ...Object.values(c.vendors ?? {}).map((v) => v?.id), ...(c.ownSessions ?? [])]).filter(Boolean));
  const rows = [];
  if (existsSync(indexPath(cfg))) {
    const db = openHubIndex(cfg);
    try { rows.push(...db.prepare("SELECT id, provider, file, cwd FROM sessions WHERE provider IN ('codex', 'gemini')").all().filter((r) => within(r.cwd, root) || ids.has(r.id))); } finally { db.close(); }
  }
  const names = new Set();
  const add = (name, file) => { if (!names.has(name)) { names.add(name); entries.push(entry(name, file)); } };
  const codexIds = new Set();
  for (const r of rows.filter((x) => transcriptExists(x.provider, x.file))) {
    const path = r.file.split(/[\\/]/);
    if (r.provider === 'gemini') {
      const dir = dirname(dirname(r.file));
      if (!existsSync(join(dir, '.project_root'))) continue; // nobody could tell whose it is
      add(`native/gemini/tmp/${basename(dir)}/.project_root`, join(dir, '.project_root')); // first: import goes by it
      add(`native/gemini/tmp/${basename(dir)}/chats/${basename(r.file)}`, r.file);
      counts.gemini += 1;
    } else {
      const at = path.findLastIndex((x) => x === 'sessions' || x === 'archived_sessions');
      if (at < 0) continue;
      add(`native/codex/${path.slice(at).join('/')}`, r.file);
      codexIds.add(r.id);
      counts.codex += 1;
    }
  }
  const titles = join(hub, 'codex', 'session_index.jsonl');
  if (codexIds.size && existsSync(titles)) {
    const mine = readFileSync(titles, 'utf8').split('\n').filter((l) => { try { return codexIds.has(JSON.parse(l).id); } catch { return false; } });
    if (mine.length) entries.push({ name: 'native/codex/session_index.jsonl', data: Buffer.from(`${mine.join('\n')}\n`), size: 0 });
  }
  for (const e of entries) if (e.data) e.size = e.data.length;
  const used = new Set(chats.map((c) => c.current).filter(Boolean));
  const manifest = {
    format: FORMAT, version: VERSION, createdAt: new Date().toISOString(),
    source: { platform: process.platform }, native: true, counts, folder: root,
    before: foldersBefore(movesOf(hub), root), // named in what was recorded there
    files: entries.length, bytes: entries.reduce((s, e) => s + e.size, 0),
    roots: [{ path: root, home: false, folders: 1 }], claudeDirs,
    profiles: Object.entries(cfg.profiles).filter(([n]) => used.has(n)).map(([name, p]) => ({ name, provider: p.provider })),
    poolOrder: [],
  };
  return { entries, manifest };
}

export async function packProject(cfg, folder, { onProgress } = {}) {
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Không tìm thấy thư mục ${folder}`);
  const { chats, claude, codex, gemini } = planProject(cfg, folder).manifest.counts;
  if (!(chats + claude + codex + gemini)) throw new Error('Dự án này chưa có lịch sử nào để mang đi');
  // a project from somebody else may have a link there, to a file of yours that would be written over
  const link = (p) => lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink();
  if (link(join(folder, PACK_DIR))) throw new Error('.acvx trong dự án này là một liên kết. Xoá nó rồi thử lại.');
  const dir = ensureDir(join(folder, PACK_DIR));
  for (const f of [join(dir, '.gitignore'), packFile(folder), `${packFile(folder)}.part`]) if (link(f)) rmSync(f);
  writeFileSync(join(dir, '.gitignore'), '# ACVX: your conversations, not for git\n*\n');
  const r = await exportPack(cfg, packFile(folder), { plan: () => planProject(cfg, folder), chats: () => chatsIn(cfg, folder).map((c) => c.id).sort(), overwrite: true, onProgress });
  markPack(cfg, folder, r.manifest.createdAt);
  return r;
}

/** The pack in this folder: { at, from, counts, size, taken }, or null. One that cannot be read is none. */
export async function packIn(cfg, folder) {
  const file = packFile(folder);
  const st = statSync(file, { throwIfNoEntry: false });
  if (!st?.isFile()) return null;
  const man = await inspectPack(file).catch(() => null);
  if (typeof man?.folder !== 'string') return null;
  const n = (x) => Math.max(0, Math.trunc(Number(x)) || 0);
  const c = man.counts ?? {};
  return {
    at: String(man.createdAt ?? ''), from: man.folder.slice(0, 1000), size: st.size,
    chats: n(c.chats), sessions: n(c.claude) + n(c.codex) + n(c.gemini),
    taken: readMeta(cfg).groups[normCwd(folder)]?.pack === String(man.createdAt ?? ''),
  };
}

/** `cfg.takePacks: false` turns this off: packs are still made, seen and read, and a backup you choose yourself is still taken in. */
export async function takePack(cfg, folder, options = {}) {
  if (cfg.takePacks === false) throw new Error('Nhận lịch sử từ thư mục dự án đang tắt (takePacks trong config.json)');
  const man = await inspectPack(packFile(folder));
  if (typeof man.folder !== 'string') throw new Error('Không phải lịch sử của một dự án');
  // everything in it names the folder it has here, also what was recorded before it had the one it comes from
  const here = [{ from: man.folder, to: folder }];
  const before = (Array.isArray(man.before) ? man.before : []).slice(0, 100).filter((m) => typeof m?.from === 'string' && m.from.length < 1000 && (winLike(m.from) || m.from.startsWith('/')) && within(m.to, man.folder)).map((m) => ({ from: m.from, to: remapPath(m.to, here) }));
  return importPack(cfg, man.file, { ...options, map: [...here, ...before], only: cleanRoot(folder), taken: { folder, at: String(man.createdAt ?? '') } });
}
