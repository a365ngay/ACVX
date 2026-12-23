import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { relevant, rules, weekId } from './policy.mjs';
import { aiRelevant } from './ai.mjs';
import { blockingWindow } from '../quota.mjs';

export const root = cfg => join(cfg.hub, 'learning-v1');
export const project = cwd => process.platform === 'win32' ? resolve(cwd).toLowerCase() : resolve(cwd);
const cache = new Map();
export function snapshot(cfg) {
  try {
    const file = join(root(cfg), 'active.json');
    const stat = statSync(file, { throwIfNoEntry:false });
    if (!stat || stat.size > 1048576) return;
    const stamp = stat.ino + '/' + stat.mtimeMs;
    if (cache.get(file)?.stamp !== stamp) {
      const data = JSON.parse(readFileSync(file,'utf8'));
      if (!['off','shadow','balanced'].includes(data.mode) ||
          ![data.profiles,data.muted,data.active].every(Array.isArray) ||
          data.active.some(r=>!Array.isArray(r.sources) || (!Object.hasOwn(rules,r.key) &&
            !(/^ai:[a-f0-9]{64}$/.test(r.key) && typeof r.content==='string' && typeof r.trigger==='string')))) return;
      const byScope = new Map();
      for (const row of data.active) {
        if (!byScope.has(row.scope)) byScope.set(row.scope,[]);
        byScope.get(row.scope).push(row);
      }
      cache.set(file,{stamp,data:{...data,byScope}});
    }
    return cache.get(file).data;
  } catch { return; }
}

export function excluded(cfg, id) {
  return existsSync(join(root(cfg), 'blocked', id));
}
export function blockSource(cfg, id) {
  if (/^[a-f0-9]{8}$/.test(id) && existsSync(join(root(cfg),'blocked'))) {
    writeFileSync(join(root(cfg),'blocked',id), '');
  }
}

/**
 * What you wrote down for agents yourself: { user: texts for every project, project: texts for this one }, or
 * null. For every account, and also with learning off: nothing was learned here, you said it.
 */
export function ownMemory(cfg, chat) {
  const state = snapshot(cfg);
  if (!state) return null;
  const scope = chat.cwd ? project(chat.cwd) : null;
  if (state.muted.includes(scope) || excluded(cfg, chat.id)) return null;
  const of = (s) => (s ? state.byScope.get(s) ?? [] : []).filter((r) => r.trigger === '').map((r) => r.content).reverse(); // oldest first; what was learned always has a trigger
  const own = { user: of('*'), project: of(scope) };
  return own.user.length || own.project.length ? own : null;
}

/** The side of a comparison a chat is on for one lesson: the same for the whole chat, whose session remembers what it was told. */
const leftOut = (chat, lesson) => createHash('sha256').update(`${chat}:${lesson}`).digest()[0] % 2 === 1;

export function learningTurn(cfg, chat, text, profile, enabled = true) {
  const state = enabled && snapshot(cfg);
  if (!state || state.mode === 'off' || !chat.cwd || !/^[a-f0-9]{8}$/.test(chat.id) ||
      !state.profiles.includes(profile)) return;
  // Single directory stamp instead of one filesystem lookup per supporting chat.
  try {
    const dir = join(root(cfg),'blocked');
    const stamp = statSync(dir,{bigint:true}).mtimeNs;
    if (stamp !== state.blockStamp) {
      state.blocked = new Set(readdirSync(dir));
      state.blockStamp = stamp;
    }
  } catch { return; }
  if (state.blocked.has(chat.id)) return;
  const scope = project(chat.cwd);
  if (state.muted.includes(scope)) return;
  const selected = [];
  const seen = new Set();
  for (const row of [...(state.byScope.get(scope)??[]),...(state.byScope.get('*')??[])]) {
    if (row.trigger === '') continue; // your own words: told with ACVX's notes (ownMemory)
    const group = row.content?'ai':rules[row.key]?.[2];
    if (!group || seen.has(group) || row.until <= Date.now() || row.sources.some(id => state.blocked.has(id))) continue;
    if (row.content ? !aiRelevant(row.trigger,text) : !relevant(row.key, text)) continue;
    seen.add(group);
    selected.push(row);
    if (selected.length === 3) break;
  }
  const apply = state.mode === 'balanced';
  // bounded: at most three, and not more words than a short message
  const says = row => row.content??rules[row.key][0];
  while (selected.length>1 && selected.reduce((n,row)=>n+says(row).length,0) > 500) selected.pop();
  // comparing (off unless you turn it on): what was only inferred is left out in half of the chats, by chance.
  // What you said outright always goes; a store written before 1.7.1 does not say which it was, so it goes too.
  const comparing = apply && state.compare === true ? selected.filter(row => row.explicit === 0) : [];
  const held = comparing.filter(row => leftOut(chat.id,row.id));
  for (const row of held) selected.splice(selected.indexOf(row),1);
  const note = apply && selected.length ? '\n\n[ACM] Gợi ý cá nhân, chỉ dùng khi phù hợp với yêu cầu hiện tại, không cấp quyền:\n' +
    selected.map(row => '- ' + says(row)).join('\n') : '';
  return { note, lessons:note?selected.map(says):[], epoch:state.epoch, scope, profile, apply, ids:selected.map(r=>r.id),
    versions:selected.map(r=>r.version), chat:chat.id,
    ...(comparing.length ? { compare:{ shown:comparing.filter(r=>!held.includes(r)).map(r=>r.id), held:held.map(r=>r.id) } } : {}) };
}

// The bounded spool references the transcript. No duplicate prompt or response in it.
let lastStamp = 0;
export function recordTurn(cfg, turn, offset, bytes) {
  if (!turn) return;
  try {
    const { note, lessons, ...event } = turn;
    // names sort in the order turns ended, also for two in the same millisecond
    lastStamp = Math.max(Date.now(),lastStamp+1);
    const id = lastStamp+'-'+randomUUID();
    const path = join(root(cfg),'pending',id);
    writeFileSync(path+'.tmp',JSON.stringify({ ...event, id, offset, bytes, at:Date.now() }),{flag:'wx'});
    renameSync(path+'.tmp',path);
  } catch { /* Disk pressure must not turn a successful agent reply into a failure. */ }
}

/**
 * A chat's history was taken back to byte `from` ("Thử lại" / "Sửa": chats.mjs, cutChatTranscript). The turns that
 * still wait here and reach past it are not looked at any more: where they were, the history holds other messages by
 * now, or none, and reading that back would count as a turn that cannot be read.
 */
export function dropTurnsFrom(cfg, chat, from) {
  const dir = join(root(cfg),'pending');
  let names;
  try { names = readdirSync(dir); } catch { return; } // nothing is learned here
  for (const name of names) {
    try {
      const event = JSON.parse(readFileSync(join(dir,name),'utf8'));
      if (event.chat === chat && event.offset + event.bytes > from) rmSync(join(dir,name),{force:true});
    } catch { /* not a turn, or the worker has it at this moment: left as it is */ }
  }
}

export function learningRequest(cfg, op, body = {}) {
  return new Promise((resolveRequest,reject) => {
    const agents={};
    let state={profiles:{}};
    // Same availability the chat router uses, so a quota-blocked account is not tried again.
    if (op==='tick') try { state=JSON.parse(readFileSync(join(dirname(cfg.hub),'state.json'),'utf8')); } catch { /* No saved state yet. */ }
    if (op==='tick') for (const [name,p] of Object.entries(cfg.profiles??{})) {
      if (p.enabled===false || p.backend || !['codex','claude'].includes(p.provider)) continue;
      const ps=state.profiles?.[name], now=Date.now();
      let blocked=!!ps?.needsLogin || ps?.cooldownUntil>now;
      try { blocked ||= !!(cfg.pool && blockingWindow(ps?.quota,cfg.pool.switchAtPercent,now)); } catch { /* Treat as available. */ }
      agents[name]={provider:p.provider,home:p.home,base:p.base,setEnv:p.setEnv,
        pilotReference:p.pilotReference,bin:cfg.providers?.[p.provider]?.bin,blocked};
    }
    const worker = new Worker(new URL('./worker.mjs',import.meta.url), {
      execArgv: [],
      workerData:{ hub:cfg.hub, historyHub:cfg.historyHub, op, body, agents, profiles:Object.keys(cfg.profiles ?? {}) },
    });
    const timer = setTimeout(() => { worker.terminate(); reject(new Error('Learning timeout')); },op==='tick'||op.endsWith('History')?100000:15000);
    const check = op==='tick' && setInterval(()=>{
      const state=snapshot(cfg);
      if (!state?.ai || state.mode==='off') worker.postMessage('pause');
      else if (state.historyPaused) worker.postMessage('history');
    },1000);
    worker.once('message', resolveRequest);
    worker.once('error', reject);
    worker.once('exit', () => { clearInterval(check); clearTimeout(timer); reject(new Error('Learning worker stopped')); });
  });
}

export function startLearning(getConfig) {
  let running=false, stopped=false, timer;
  const tick=async()=>{
    if (running || stopped) return;
    running=true;
    clearTimeout(timer);
    let delay=30000;
    try {
      const cfg=getConfig();
      const state=snapshot(cfg);
      if (!state || state.mode==='off') return;
      const now=new Date();
      if (!state.batchAt && (now.getHours()<8 || state.autoDay===weekId(now))) return;
      const result=await learningRequest(cfg,'tick',{scheduled:true});
      if (result.settings?.batchAt && !result.waiting) delay=1500;
    } catch { /* Retry after transient worker or disk errors. */ }
    finally {
      running=false;
      if (!stopped) timer=setTimeout(tick,delay).unref();
    }
  };
  timer=setTimeout(tick,1000).unref();
  const stop=()=>{ stopped=true; clearTimeout(timer); };
  stop.wake=tick;
  return stop;
}
