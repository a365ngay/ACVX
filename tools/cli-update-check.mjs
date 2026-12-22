/*
 * Lets ACVX bring the real agent programs up to date, from npm itself: Claude Code, Codex and Gemini CLI in the
 * versions installed globally here (older than the newest). No account and no model call. It changes the programs
 * of the computer it runs on, so it is for a test computer: ACVX_TEST_COMPUTER=1 (cli-probe.yml).
 */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (process.env.ACVX_TEST_COMPUTER !== '1') { console.error('Bài này cập nhật CLI của máy đang chạy. Chỉ dành cho máy thử: ACVX_TEST_COMPUTER=1.'); process.exit(2); }
const home = process.env.ACM_HOME = mkdtempSync(join(tmpdir(), 'acvx-cli-update-'));
const { createCliUpdates, npmCopy, npmRunner } = await import('../src/cli-update.mjs');
const { PROVIDERS } = await import('../src/providers.mjs');

let bad = 0;
const said = (ok, what, more = '') => { if (!ok) bad += 1; console.log(`  ${ok ? 'đạt      ' : 'KHÔNG ĐẠT'}  ${what}${more ? `: ${more}` : ''}`); };
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const make = (npm = npmRunner()) => createCliUpdates({ cfg: () => ({ providers: {} }), busy: () => false, npm });
const settle = async (u) => { while (u.working()) await u.working().done; };

const u = make();
await u.check(true);
const before = u.list();
console.log(`${process.platform} ${process.arch} · Node ${process.versions.node}\n${before.map((c) => `${c.label} ${c.version} → ${c.newer ?? 'không có bản mới hơn'}`).join('\n')}\n`);
said(before.filter((c) => c.npm && !c.locked).length === 3, 'nhận ra cả ba bản npm đã cài, ghi được vào thư mục cài');
for (const c of before.filter((x) => x.newer)) {
  const t = Date.now();
  u.want(c.id);
  await settle(u);
  const now = u.list().find((x) => x.id === c.id);
  said(now.version === c.newer && !now.last?.error, `${c.label}: ${c.version} lên ${c.newer}, chạy được`, `${Math.round((Date.now() - t) / 1000)} giây${now.last?.error ? `, ${now.last.error}` : ''}`);
}

// a new version that does not start: what was there comes back. Its files are emptied right after npm put them there
const target = before.find((c) => c.id === 'claude' && c.newer);
if (target) {
  const real = npmRunner();
  const spoil = (id) => { const { dir } = npmCopy(id, PROVIDERS[id].bin); for (const f of readdirSync(dir, { recursive: true })) if (/(^|[\\/])(claude(\.exe)?|cli\.js|cli-wrapper\.c?js)$/.test(f)) try { writeFileSync(join(dir, f), ''); } catch { /* a folder */ } };
  await real(['install', '-g', '--no-audit', '--no-fund', `${PROVIDERS.claude.npmPackage}@${target.version}`], 600_000);
  let first = true;
  const v = make(async (args, ms) => { const r = await real(args, ms); if (args[0] === 'install' && first) { first = false; spoil('claude'); } return r; });
  await v.check(true); v.want('claude'); await settle(v);
  let now = v.list().find((x) => x.id === 'claude');
  said(now.version === target.version && /trả lại bản cũ/.test(now.last?.error ?? ''), `Claude Code: bản mới hỏng thì trả lại ${target.version}`, `${now.version}, ${now.last?.error}`);

  // ACVX ended in the middle: the next start puts it right
  writeFileSync(join(home, 'cli-update.json'), JSON.stringify({ id: 'claude', prefix: npmCopy('claude', 'claude').prefix, from: target.version }));
  spoil('claude');
  const w = make();
  await w.recover(); await wait(100);
  now = w.list().find((x) => x.id === 'claude');
  await w.check(true); w.want('claude'); await settle(w);
  const last = w.list().find((x) => x.id === 'claude');
  said(now.version === target.version && last.version === target.newer && !last.last?.error, 'Claude Code: bị ngắt giữa lúc cập nhật, lần mở sau tự chữa rồi cập nhật tiếp được', `${now.version} rồi ${last.version}`);
}
rmSync(home, { recursive: true, force: true });
console.log(bad ? `\n${bad} chỗ không đạt` : '\nĐạt hết');
process.exit(bad ? 1 : 0);
