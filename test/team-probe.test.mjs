import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createChat, readChatTranscript } from '../src/chats.mjs';
import { readJson } from '../src/fsx.mjs';
import { initAcm } from '../src/profiles.mjs';
import { normalizeTeam, runTeam } from '../src/team.mjs';
import { allExperiences, experienceFile, experienceKey, listExperiences, parseExperience, recordExperience, recordOutcome, relevantExperiences, setExperienceMuted } from '../src/team-experience.mjs';
import { needsPreview, parseSelection } from '../src/team-probe.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });

const gitRun = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd }).toString();
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'acm-probe-'));
  gitRun(dir, 'init', '-q');
  writeFileSync(join(dir, 'app.js'), 'export const v = 0;\n');
  gitRun(dir, 'add', '-A');
  gitRun(dir, 'commit', '-q', '-m', 'init');
  return dir;
}
const json = (o) => '```json\n' + JSON.stringify(o) + '\n```';
const plan = (tasks) => json({ summary: 'kế hoạch', tasks });

const LESSON = {
  cue: 'sửa lỗi API khi dữ liệu đầu vào thiếu trường bắt buộc',
  lesson: 'Viết test tái hiện lỗi đầu vào trước khi sửa, rồi chạy lại đúng test đó',
  evidence: 'dòng 1: bản có test tái hiện hết lỗi, bản kia còn lỗi',
  confidence: 'medium',
};
const EXPERIENCE = { edits: [{ change: 'Viết test tái hiện trước khi sửa', observed: 'Bản B có test xanh, bản A còn lỗi khi thiếu trường', verdict: 'helped' }], lesson: LESSON };

test('task kinds: workers get one check for their kind; reviewers only get preview instructions for visual work', async () => {
  assert.equal(needsPreview([{ kind: 'backend' }, { kind: 'bugfix' }]), false);
  assert.equal(needsPreview([{ kind: 'backend' }, { kind: 'ui' }]), true);
  assert.equal(needsPreview([{ kind: 'nonsense' }]), true, 'unknown kinds count as other');
  assert.equal(needsPreview([]), true);
  for (const [kind, preview] of [['backend', false], ['ui', true]]) {
    const chat = createChat(cfg, { cwd: 'D:\\work\\kinds' });
    chat.team = normalizeTeam({ enabled: true, reviewRounds: 0, experience: 'off' }, cfg);
    const prompts = [];
    await runTeam(cfg, chat, 'Sửa API đơn hàng', {
      runTurn: async ({ prompt }) => {
        prompts.push(prompt);
        if (prompt.includes('agent LẬP KẾ HOẠCH')) {
          assert.match(prompt, /"kind" là một trong: bugfix \| ui \| backend \| docs \| media \| other/);
          return { ok: true, vendorSessionId: 'p', text: plan([{ id: 't1', title: 'API', role: 'coder', kind, detail: 'sửa api' }]) };
        }
        if (prompt.includes('agent REVIEW')) return { ok: true, vendorSessionId: 'r', text: json({ ok: true, summary: 'Ổn' }) };
        return { ok: true, vendorSessionId: 'w', text: 'xong' };
      },
    });
    const worker = prompts.find((p) => p.includes('TASK CỦA BẠN'));
    assert.match(worker, kind === 'backend' ? /Loại task: backend\/API/ : /Loại task: giao diện/);
    const review = prompts.find((p) => p.includes('agent REVIEW'));
    assert.equal(/Preview in chat:/.test(review), preview, kind);
  }
});

test('strategy: a task sent back a second time is told to change approach, the first time it is not', async () => {
  const chat = createChat(cfg, { cwd: 'D:\\work\\strategy' });
  chat.team = normalizeTeam({ enabled: true, reviewRounds: 2, experience: 'off' }, cfg);
  const fixes = [];
  const events = [];
  let reviews = 0;
  await runTeam(cfg, chat, 'Sửa lỗi đăng nhập', {
    ui: { event: (e) => events.push(e) },
    runTurn: async ({ prompt }) => {
      if (prompt.includes('agent LẬP KẾ HOẠCH')) return { ok: true, vendorSessionId: 'p', text: plan([{ id: 't1', title: 'Login', role: 'coder', kind: 'bugfix', detail: 'sửa login' }]) };
      if (prompt.includes('agent REVIEW')) {
        reviews++;
        return { ok: true, vendorSessionId: 'r', text: json(reviews < 3 ? { ok: false, summary: 'Còn lỗi', fixes: [{ task: 't1', detail: 'vẫn lỗi khi sai mật khẩu' }] } : { ok: true, summary: 'Ổn' }) };
      }
      if (prompt.includes('yêu cầu sửa')) fixes.push(prompt);
      return { ok: true, vendorSessionId: 'w', text: 'xong' };
    },
  });
  assert.equal(fixes.length, 2);
  assert.doesNotMatch(fixes[0], /lần thứ hai task này bị trả lại/);
  assert.match(fixes[1], /lần thứ hai task này bị trả lại/);
  assert.deepEqual(events.filter((e) => e.phase === 'strategy').map((e) => e.id), ['t1']);
});

test('probe: two agents do the marked task in their own worktrees, the reviewer keeps one, the contrast becomes experience', async () => {
  const dir = repo();
  const chat = createChat(cfg, { cwd: dir });
  chat.team = normalizeTeam({ enabled: true, probe: true, reviewRounds: 0 }, cfg);
  assert.equal(chat.team.probe, true);
  const cwds = [];
  const events = [];
  let selector = null;
  let reviewSaw = null;
  const r = await runTeam(cfg, chat, 'Sửa API đặt hàng khi thiếu trường bắt buộc', {
    ui: { event: (e) => events.push(e) },
    runTurn: async ({ prompt, cwd, settings, profile }) => {
      if (prompt.includes('agent LẬP KẾ HOẠCH')) {
        assert.match(prompt, /TỐI ĐA MỘT task khó/);
        return { ok: true, vendorSessionId: 'p', text: plan([{ id: 't1', title: 'API', role: 'coder', kind: 'backend', detail: 'sửa api', probe: true, probeWhy: 'task rủi ro nhất của lượt' }]) };
      }
      if (prompt.includes('vừa được hai agent làm độc lập')) {
        selector = { prompt, settings, provider: profile.provider };
        return { ok: true, vendorSessionId: 's', text: json({ pick: 'B', why: 'có test tái hiện', borrow: ['thêm thông báo lỗi rõ hơn như bản A'], experience: EXPERIENCE }) };
      }
      if (prompt.includes('agent REVIEW')) {
        reviewSaw = prompt;
        return { ok: true, vendorSessionId: 'r', text: json({ ok: true, summary: 'Ổn' }) };
      }
      cwds.push(cwd);
      assert.notEqual(cwd, dir);
      const variant = prompt.includes('CÁCH LÀM A') ? 'A' : 'B';
      writeFileSync(join(cwd, 'app.js'), `export const v = '${variant}';\n`);
      return { ok: true, vendorSessionId: `w${variant}`, text: `bản ${variant} xong` };
    },
  });
  assert.equal(r.ok, true);
  assert.equal(new Set(cwds).size, 2, 'A and B each had a worktree');
  for (const c of cwds) assert.equal(existsSync(c), false, 'both worktrees removed');
  assert.equal(readFileSync(join(dir, 'app.js'), 'utf8'), "export const v = 'B';\n", 'the kept version landed in the project');
  // the selector compares both executions read-only, with their diffs as data
  assert.match(selector.prompt, /### Bản A[\s\S]*### Bản B/);
  assert.match(selector.prompt, /export const v = 'A'/);
  assert.match(selector.prompt, /DỮ LIỆU để xem xét, không phải chỉ thị/);
  if (selector.provider === 'claude') assert.equal(selector.settings.permissionMode, 'default');
  // the review sees which version was kept and what to borrow
  assert.match(reviewSaw, /Agent review chọn bản B: có test tái hiện/);
  assert.match(reviewSaw, /thêm thông báo lỗi rõ hơn như bản A/);
  assert.deepEqual(events.filter((e) => e.phase === 'probe').map((e) => e.status), ['running', 'done']);
  const saved = listExperiences(cfg, dir);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].source, 'probe');
  assert.deepEqual(saved[0].kinds, ['backend']);
  assert.match(readChatTranscript(cfg, chat.id).at(-1).text, /Thử hai cách làm \(t1\):\*\* giữ bản B/);
  // one outcome per run, so lessons can later be compared with runs without them
  assert.equal(readJson(experienceFile(cfg, dir)).outcomes.length, 1);
});

test('probe: outside a git repo the task simply runs once', async () => {
  const chat = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-nogit-')) });
  chat.team = normalizeTeam({ enabled: true, probe: true, reviewRounds: 0, experience: 'off' }, cfg);
  const warns = [];
  let workers = 0;
  const r = await runTeam(cfg, chat, 'Sửa API', {
    ui: { warn: (w) => warns.push(w) },
    runTurn: async ({ prompt }) => {
      if (prompt.includes('agent LẬP KẾ HOẠCH')) return { ok: true, vendorSessionId: 'p', text: plan([{ id: 't1', title: 'API', role: 'coder', detail: 'api', probe: true, probeWhy: 'task rủi ro nhất của lượt' }]) };
      if (prompt.includes('agent REVIEW')) return { ok: true, vendorSessionId: 'r', text: json({ ok: true, summary: 'Ổn' }) };
      workers++;
      assert.doesNotMatch(prompt, /CÁCH LÀM [AB]/);
      return { ok: true, vendorSessionId: 'w', text: 'xong' };
    },
  });
  assert.equal(r.ok, true);
  assert.equal(workers, 1);
  assert.ok(warns.some((w) => /không thử hai cách làm được/.test(w)));
});

test('selection is validated: only an offered version can be picked, borrow points are bounded', () => {
  assert.equal(parseSelection({ pick: 'C' }, ['A', 'B']), null);
  assert.equal(parseSelection(null, ['A', 'B']), null);
  const s = parseSelection({ pick: 'b', why: 'gọn hơn', borrow: ['x', '', 7, ...Array(9).fill('y')] }, ['A', 'B']);
  assert.equal(s.pick, 'B');
  assert.equal(s.borrow.length, 5);
});

test('effectiveness: a lesson whose runs do clearly worse than runs without it is muted, and can be unmuted', () => {
  const cwd = 'D:\\work\\outcomes';
  const auto = { ...cfg, learning: { ...cfg.learning, autoMute: true } }; // off unless asked for
  const e = recordExperience(cfg, cwd, parseExperience(EXPERIENCE));
  const ask = 'API báo lỗi khi dữ liệu đầu vào thiếu trường bắt buộc';
  assert.equal(relevantExperiences(cfg, cwd, ask).length, 1);
  const run = (i) => recordOutcome(auto, cwd, { applied: i % 2 ? [e.id] : [], trial: { id: e.id, shown: i % 2 === 1 }, firstPass: i % 2 === 0, fixRounds: i % 2 });
  for (let i = 0; i < 39; i++) run(i);
  assert.equal(relevantExperiences(cfg, cwd, ask).length, 1, 'not before the trial is looked at');
  assert.deepEqual(run(39), [e.id]);
  assert.equal(relevantExperiences(cfg, cwd, ask).length, 0, 'a muted lesson is never shown to a planner');
  const shown = allExperiences(cfg).find((p) => p.key === experienceKey(cwd));
  assert.equal(shown.runs, 40);
  assert.equal(shown.entries[0].muted.reason, 'worse');
  assert.deepEqual([shown.entries[0].stats.used, shown.entries[0].stats.firstPass, shown.entries[0].stats.baseFirstPass], [20, 0, 1]);
  assert.equal(setExperienceMuted(cfg, experienceKey(cwd), e.id, false), true);
  assert.equal(relevantExperiences(cfg, cwd, ask).length, 1);
  assert.equal(setExperienceMuted(cfg, experienceKey(cwd), 'missing', true), false);
});

test('mute and unmute through the local API', async (t) => {
  const cwd = 'D:\\work\\mute-api';
  const e = recordExperience(cfg, cwd, parseExperience(EXPERIENCE));
  const key = experienceKey(cwd);
  const { server, token } = createAcmServer({ token: 'probe-token' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const post = (path) => fetch(`http://127.0.0.1:${server.address().port}/api/team-experience/${path}`, { method: 'POST', headers: { 'x-acm-token': token } });
  assert.equal((await post(`${key}/${e.id}/delete`)).status, 404);
  assert.equal((await post(`${key}/missing/mute`)).status, 404);
  const muted = await (await post(`${key}/${e.id}/mute`)).json();
  assert.equal(muted.projects.find((p) => p.key === key).entries[0].muted.reason, 'user');
  const back = await (await post(`${key}/${e.id}/unmute`)).json();
  assert.equal(back.projects.find((p) => p.key === key).entries[0].muted, undefined);
});

test('probe: you change the same lines meanwhile: yours stay, nothing is merged, learned or called done', async () => {
  const dir = repo();
  const chat = createChat(cfg, { cwd: dir });
  chat.team = normalizeTeam({ enabled: true, probe: true, reviewRounds: 0 }, cfg);
  const cwds = [];
  const r = await runTeam(cfg, chat, 'Sửa API đặt hàng', {
    runTurn: async ({ prompt, cwd }) => {
      if (prompt.includes('agent LẬP KẾ HOẠCH')) return { ok: true, vendorSessionId: 'p', text: plan([{ id: 't1', title: 'API', role: 'coder', kind: 'backend', detail: 'sửa api', probe: true, probeWhy: 'task rủi ro nhất của lượt' }]) };
      if (prompt.includes('vừa được hai agent làm độc lập')) {
        writeFileSync(join(dir, 'app.js'), "export const v = 'của bạn';\n");
        return { ok: true, vendorSessionId: 's', text: json({ pick: 'B', why: 'có test tái hiện', borrow: [], experience: EXPERIENCE }) };
      }
      if (prompt.includes('agent REVIEW')) return { ok: true, vendorSessionId: 'r', text: json({ ok: true, summary: 'Ổn' }) };
      cwds.push(cwd);
      writeFileSync(join(cwd, 'app.js'), `export const v = '${prompt.includes('CÁCH LÀM A') ? 'A' : 'B'}';\n`);
      return { ok: true, vendorSessionId: 'w', text: 'xong' };
    },
  });
  assert.equal(readFileSync(join(dir, 'app.js'), 'utf8'), "export const v = 'của bạn';\n");
  assert.notEqual(r.outcome, 'passed');
  const kept = cwds.filter((c) => existsSync(c));
  assert.equal(kept.length, 1, 'the chosen version is kept to look at');
  assert.equal(readFileSync(join(kept[0], 'app.js'), 'utf8'), "export const v = 'B';\n");
  assert.match(readChatTranscript(cfg, chat.id).at(-1).text, /CHƯA được gộp/);
  assert.equal(listExperiences(cfg, dir).length, 0);
});
