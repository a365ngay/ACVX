/* One of several processes at work in the same store of undo points (store-lock.test.mjs). `node store-worker.mjs <job> <json>` */
import fs, { existsSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

import { git, repoFor, snapshot, undo } from '../../src/checkpoint.mjs';
import { tidyStore } from '../../src/checkpoint-tidy.mjs';
import { inStore, isBusy } from '../../src/store-lock.mjs';

const [job, text] = process.argv.slice(2);
const o = JSON.parse(text);
const cfg = { hub: o.hub };
const say = (x) => process.stdout.write(`${JSON.stringify(x)}\n`);
const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const die = () => { process.kill(process.pid, 'SIGKILL'); return new Promise(() => {}); };

const jobs = {
  /** Takes the lock `rounds` times; a file that only one may make at a time shows whether another was in there. */
  async hold() {
    const mark = join(o.hub, 'inside');
    let clashes = 0;
    for (let i = 0; i < o.rounds; i += 1) {
      await inStore(o.store, 'snapshot', async () => {
        try { writeFileSync(mark, String(process.pid), { flag: 'wx' }); } catch { clashes += 1; return; }
        await sleep(Math.random() * 4);
        rmSync(mark);
      }, { wait: 60_000 });
    }
    say({ clashes });
  },
  /** Holds the lock until it is killed. */
  async keep() { await inStore(o.store, o.what ?? 'snapshot', async () => { say('in'); await sleep(600_000); }); },
  async snap() {
    for (let i = 0; i < o.rounds; i += 1) {
      const body = `${process.pid} ${i}\n`;
      writeFileSync(join(o.dir, 'a.txt'), body);
      writeFileSync(join(o.dir, 'v.bin'), Buffer.alloc(20_000, `${process.pid}.${i}.`));
      say({ id: await snapshot(cfg, o.dir, `${i}`), body });
      await sleep(Math.random() * 500);
    }
  },
  /** Tidies as harshly as can be until there is a file named `until`, at least `rounds` times. */
  async tidy() {
    const did = {};
    for (let i = 0; i < o.rounds || (o.until && !existsSync(o.until)); i += 1) {
      const r = await tidyStore(o.store, { cwd: o.dir, limits: { file: 1000, total: 3000 }, worth: 1, most: 3000, expire: o.expire ?? '1.hour.ago', now: Date.now() + 2 * 86_400_000 })
        .catch((e) => (isBusy(e) ? 'busy' : e.message));
      did[r] = (did[r] ?? 0) + 1;
      await sleep(Math.random() * 60);
    }
    say(did);
  },
  /** Dies at the git call number `at`: 'before' it, while it runs ('during'), or right 'after' it. */
  async tidyDie() {
    let n = 0;
    const call = async (args, more) => {
      n += 1;
      if (n !== o.at) return git(args, more);
      if (o.when === 'before') return die();
      const r = git(args, more);
      if (o.when === 'during') { await sleep(12); return die(); }
      await r;
      return die();
    };
    say({ done: await tidyStore(o.store, { cwd: o.dir, limits: { file: 1000, total: 3000 }, worth: 1, expire: 'now', call }), calls: n });
  },
  async snapDie() { setTimeout(die, o.ms); await snapshot(cfg, o.dir); say('done'); },
  async undoDie() { setTimeout(die, o.ms); await undo(cfg, o.dir, o.pre, o.post); say('done'); },
  async undo() { const r = await undo(cfg, o.dir, o.pre, o.post); say({ conflicts: r.conflicts.length, restored: r.restored.length }); },
  /** Dies when it has written `at` things into the project: each file is written beside its place, then takes it. */
  async undoStep() {
    let n = 0;
    const step = (f) => (...a) => {
      const r = f(...a);
      if (a.some((p) => /\.acvx-[0-9a-f]{16}-\d+$/.test(String(p))) && (n += 1) === o.at) process.kill(process.pid, 'SIGKILL');
      return r;
    };
    for (const name of ['copyFileSync', 'renameSync']) fs[name] = step(fs[name]);
    syncBuiltinESMExports();
    await undo(cfg, o.dir, o.pre, o.post);
    say('done');
  },
};
if (o.dir && !o.store) o.store = repoFor(cfg, o.dir);
await jobs[job]();
