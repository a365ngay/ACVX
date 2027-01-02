/*
 * ACVX is killed at any moment while a team works, opened again and told to go on, until the team is through:
 * is a finished task given out again, does one start before what it needs, is the project touched before you approve?
 * A real server in a process of its own on a throwaway home, stand-in agents. No account, no CLI.
 *
 *   node tools/team-kill-soak.mjs [--minutes 1] [--lives 3]
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : Number(process.argv[i + 1]); };
const AFTER = { t1: [], t2: [], t3: ['t1'], t4: ['t2', 't3'] };
const PLAN = { summary: 'bốn việc', tasks: Object.entries(AFTER).map(([id, after]) => ({ id, title: `Việc ${id}`, role: 'coder', detail: 'x', files: [`${id}.txt`], after })) };

if (process.argv[2] === '--serve') {
  const { createAcmServer, recordCutChanges, recoverInterrupted } = await import('../src/web/server.mjs');
  const { loadConfig } = await import('../src/config.mjs');
  const note = (x) => appendFileSync(process.env.KILL_NOTES, `${x}\n`);
  const json = (x) => ({ ok: true, vendorSessionId: 's', text: `\`\`\`json\n${JSON.stringify(x)}\n\`\`\`` });
  const ui = createAcmServer({ token: 't', ensure: async (_, b) => b, runTurn: async ({ prompt, cwd, onEvent, signal }) => {
    await sleep(Math.random() * 200);
    if (signal.aborted) return { ok: false, text: '', error: { kind: 'aborted', message: 'aborted' } };
    if (prompt.includes('agent LẬP KẾ HOẠCH')) { note('plan'); return json(PLAN); }
    if (prompt.includes('agent REVIEW')) { note('review'); return json({ ok: true, summary: 'đạt', fixes: [] }); }
    const id = /TASK CỦA BẠN: (\w+)/.exec(prompt)?.[1];
    note(`start ${id}`);
    onEvent({ type: 'tool', id, name: 'Write', detail: `${id}.txt` });
    await sleep(Math.random() * 400);
    writeFileSync(join(cwd, `${id}.txt`), `${id}\n`);
    onEvent({ type: 'tool-end', id, status: 'ok' });
    note(`end ${id}`);
    return { ok: true, text: `xong ${id}`, vendorSessionId: id };
  } });
  const c = loadConfig(); // as startWebUi does
  const again = await recoverInterrupted(c);
  await recordCutChanges(c);
  await new Promise((ok) => ui.server.listen(0, '127.0.0.1', ok));
  const { port } = ui.server.address();
  for (const id of again) ui.resumeInterrupted(id, `127.0.0.1:${port}`, port);
  console.log(`port ${port}`);
} else {
  const { makeSandbox } = await import('../test/helpers.mjs');
  const until = Date.now() + arg('minutes', 1) * 60_000;
  /** One team run after another, each in a project of its own. */
  const life = async () => {
    const { root, env } = makeSandbox();
    const notes = join(root, 'notes.txt');
    const { initAcm } = await import('../src/profiles.mjs'); initAcm({ env, log() {} });
    const { loadConfig, saveConfig } = await import('../src/config.mjs');
    const { normalizeTeam } = await import('../src/team.mjs');
    const { loadChat, saveChat } = await import('../src/chats.mjs');
    const { readRun } = await import('../src/team-run.mjs');
    const { setProjectCheck } = await import('../src/projects.mjs');
    let port = 0; let child = null;
    const sum = { runs: 0, kills: 0, asked: 0, wentOn: 0, replanned: 0 };
    const start = async () => {
      child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--serve'], { env: { ...env, KILL_NOTES: notes }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let out = ''; let err = '';
      child.stderr.on('data', (d) => { err += d; });
      port = await new Promise((ok, no) => {
        child.stdout.on('data', (d) => { out += d; const m = /port (\d+)/.exec(out); if (m) ok(Number(m[1])); });
        child.once('exit', () => no(new Error(`did not start again:\n${err.slice(0, 1500)}`)));
      });
    };
    const kill = async () => { const over = new Promise((ok) => child.once('exit', ok)); child.kill('SIGKILL'); await over; };
    const call = async (path, body) => {
      const r = await fetch(`http://127.0.0.1:${port}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-acm-token': 't', 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const text = await r.text(); let data = null; try { data = JSON.parse(text); } catch { /* a stream */ }
      return { status: r.status, data, text };
    };
    const lines = () => (existsSync(notes) ? readFileSync(notes, 'utf8').trim().split('\n').filter(Boolean) : []);
    await start();
    while (Date.now() < until) {
      const cwd = join(root, `p${sum.runs}`); mkdirSync(cwd);
      const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, stdio: 'pipe' });
      writeFileSync(join(cwd, 'check.mjs'), "console.log('# tests 1\\n# pass 1\\n# fail 0\\n# skipped 0')\n"); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'x');
      const { id } = (await call('chats', { cwd })).data;
      const cfg = loadConfig(env); setProjectCheck(cfg, cwd, { command: 'node check.mjs' }); saveConfig(cfg, env);
      const chat = loadChat(cfg, id); chat.team = normalizeTeam({ enabled: true, gate: 'hold', reviewRounds: 0 }, cfg); saveChat(cfg, chat);
      const from = lines().length;
      call(`chats/${id}/queue`, { text: 'Làm bốn việc này' }).catch(() => {});
      await sleep(150);
      const saved = new Set(); // finished, and ACVX had it on disk when it was killed
      let marks = [];
      for (let k = 0; ; k += 1) {
        assert.ok(k < 60, 'the team never got through');
        // three kills at most, then it may finish
        const end = Date.now() + (k < 3 ? 150 + Math.random() * 3000 : 15_000);
        let v = null;
        while (Date.now() < end) {
          v = (await call(`chats/${id}`)).data.chat;
          if (v.held?.length) break;
          if (v.interrupted) { sum.asked += 1; const r = await call(`chats/${id}/resume`, {}); assert.equal(r.status, 200, r.text); }
          await sleep(60);
        }
        if (v?.held?.length) break;
        if (k >= 3) { const r = readRun(loadConfig(env), id); throw new Error(`stuck: ${JSON.stringify({ interrupted: v?.interrupted, held: v?.held, run: r, notes: lines().slice(from), last: (await call(`chats/${id}`)).data.transcript?.at(-1)?.text?.slice(-700), copies: (await call("team-copies")).data })}`); }
        await kill(); sum.kills += 1;
        for (const [t, x] of Object.entries(readRun(loadConfig(env), id)?.tasks ?? {})) if (x.state === 'done') saved.add(t);
        for (const f of Object.keys(AFTER)) assert.ok(!existsSync(join(cwd, `${f}.txt`)), `the project got ${f}.txt before anyone approved`);
        marks.push({ at: lines().length, saved: [...saved] });
        await start();
      }
      const mine = lines().slice(from);
      for (const m of marks) for (const t of m.saved) assert.ok(!lines().slice(m.at).includes(`start ${t}`), `${t} was finished and was given out again`);
      for (const [t, needs] of Object.entries(AFTER)) for (const n of needs) assert.ok(mine.indexOf(`end ${n}`) >= 0 && mine.indexOf(`end ${n}`) < mine.indexOf(`start ${t}`), `${t} began before ${n} ended`);
      for (const f of Object.keys(AFTER)) assert.ok(!existsSync(join(cwd, `${f}.txt`)), 'the project is as it was until it is applied');
      const copy = (await call('team-copies')).data.copies.find((c) => c.chat === id);
      assert.equal(copy?.why, 'approve');
      if (marks.some((m) => m.saved.length)) sum.wentOn += 1;
      sum.replanned += mine.filter((x) => x === 'plan').length - 1;
      sum.runs += 1;
    }
    await kill();
    return sum;
  };
  const all = await Promise.allSettled(Array.from({ length: arg('lives', 3) }, life));
  for (const r of all) console.log(r.status === 'fulfilled' ? JSON.stringify(r.value) : `FAILED ${r.reason?.stack ?? r.reason}`.slice(0, 6000));
  process.exit(all.every((r) => r.status === 'fulfilled') ? 0 : 1);
}
