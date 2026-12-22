import { createHash } from 'node:crypto';
import { closeSync, existsSync, lstatSync, openSync, readFileSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { excluded, project } from './client.mjs';
import { conversation } from './ai.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const maxTurn = 2_000_000;

// Source and filenames always come from ACM. The browser can only choose opaque chat keys.
function locate(cfg,key) {
  const match=/^(main|local):([0-9a-f]{8})$/.exec(key);
  if (!match) return;
  const [,source,id]=match;
  const hub=source==='main'?cfg.historyHub:cfg.hub;
  if (!hub || excluded(cfg,id) || excluded({hub},id)) return;
  const meta=join(hub,'chats',id+'.json');
  const path=meta+'l';
  if (!lstatSync(meta).isFile() || !lstatSync(path).isFile()) return;
  const chat=JSON.parse(readFileSync(meta,'utf8'));
  if (chat.id!==id || !chat.cwd) return;
  // where the project was before counts too: the lessons follow it a moment later (op 'move')
  const scopes=[chat.cwd,...(Array.isArray(chat.moved)?chat.moved:[]).map(m=>m?.from).filter(Boolean)].map(project);
  return {path,scope:scopes[0],scopes,chat:source==='main'?'main-'+id:id};
}

export function available(cfg,key,scope) {
  try { return Boolean(locate(cfg,key)?.scopes.includes(scope)); } catch { return false; }
}

function* lines(path) {
  const fd=openSync(path,'r');
  try {
    const buffer=Buffer.alloc(128*1024);
    let partial=Buffer.alloc(0), start=0, position=0, large=false;
    const limit=lstatSync(path).size;
    while (position<limit) {
      const n=readSync(fd,buffer,0,Math.min(buffer.length,limit-position),position);
      if (!n) break;
      let i=0;
      while (i<n) {
        const end=buffer.subarray(0,n).indexOf(10,i);
        const piece=buffer.subarray(i,end<0?n:end);
        if (partial.length+piece.length>maxTurn) large=true;
        if (!large) partial=Buffer.concat([partial,piece]);
        if (end<0) break;
        let entry;
        try { if (!large) entry=JSON.parse(partial.toString('utf8')); } catch { /* skip damaged lines */ }
        yield {entry,offset:start,bytes:position+end+1-start,hash:digest(partial)};
        start=position+end+1;
        i=end+1;
        partial=Buffer.alloc(0);
        large=false;
      }
      position+=n;
    }
  } finally { closeSync(fd); }
}

function* turns(path,profiles,days,now) {
  let user, previous;
  for (const line of lines(path)) {
    const e=line.entry;
    if (e?.role==='user') {
      const ts=Date.parse(e.ts);
      // The orchestrator stamps the original turn and every assistant segment at completion.
      // Accept mid-turn steering only within that verified chain, never standalone injection.
      const steering=e.injected===true && previous?.profile===e.profile &&
        ['codex','claude'].includes(e.provider) && previous.provider===e.provider &&
        ts<=Date.parse(previous.ts);
      user=profiles.includes(e.profile) && (!e.injected || steering) && !e.resumed && !e.remoteInput && !e.team &&
        !e.attachments?.length && !e.answers?.length && Number.isFinite(ts) && ts<=now &&
        (!days || ts>=now-days*86400000) && !/^\s*\[(?:acm|lịch hẹn)/i.test(e.text) &&
        conversation([[e]]).some(p=>p.text.length>=6) ? line : null;
      continue;
    }
    const prior=previous;
    previous=undefined;
    if (user && e?.role==='assistant' && e.profile===user.entry.profile && !e.cut &&
        user.bytes+line.bytes<=maxTurn) {
      if (e.provider===user.entry.provider && e.ts===(user.entry.injected?prior?.ts:user.entry.ts))
        previous=e;
      yield {profile:e.profile,offset:user.offset,bytes:user.bytes+line.bytes,
        hash:digest(user.hash+line.hash),ts:Date.parse(user.entry.ts)};
    }
    user=null;
  }
}

export function inspectHistory(cfg,settings,body,now,selected=false) {
  if (!settings.ai || settings.mode==='off' || !settings.profiles.length || body.epoch!==settings.epoch)
    throw Object.assign(Error('Enable AI and save settings first'),{status:409});
  const {source,days}=body;
  const hub=source==='main'?cfg.historyHub:source==='local'?cfg.hub:null;
  if (!hub || ![0,7,30,90].includes(days)) throw Object.assign(Error('Invalid range'),{status:422});
  const dir=join(hub,'chats');
  const chats=[], jobs=[];
  let skipped=0;
  for (const file of existsSync(dir)?readdirSync(dir):[]) {
    if (!/^[a-f0-9]{8}\.jsonl$/.test(file)) continue;
    const key=source+':'+file.slice(0,8);
    if (selected && !Object.hasOwn(body.selection??{},key)) continue;
    try {
      const info=locate(cfg,key);
      if (!info || settings.muted.includes(info.scope)) continue;
      const eligible=[...turns(info.path,settings.profiles,days,now)];
      if (!eligible.length) continue;
      const signature=digest(JSON.stringify([info.scope,eligible]));
      if (selected && body.selection[key]!==signature) throw Object.assign(Error('Preview outdated'),{status:409});
      const ids=eligible.map(t=>({...t,key,chat:info.chat,scope:info.scope,
        id:'history:'+digest([key,t.offset,t.hash].join('/'))}));
      chats.push({key,scope:info.scope,signature,count:ids.length,latest:ids.at(-1).ts,
        profiles:[...new Set(ids.map(t=>t.profile))]});
      if (selected) jobs.push(...ids);
    } catch (e) {
      if (e.status) throw e;
      skipped++;
    }
  }
  if (selected && (!chats.length || chats.length!==Object.keys(body.selection).length))
    throw Object.assign(Error('Source changed'),{status:409});
  return {chats:chats.sort((a,b)=>b.latest-a.latest),jobs,skipped};
}

export function historicalEntries(cfg,row) {
  const info=locate(cfg,row.source);
  if (!info || !info.scopes.includes(row.scope) || info.chat!==row.chat || row.bytes>maxTurn) throw Error('Source unavailable');
  const fd=openSync(info.path,'r');
  try {
    const buf=Buffer.alloc(row.bytes);
    if (readSync(fd,buf,0,row.bytes,row.offset)!==row.bytes) throw Error('Short read');
    const [user,assistant]=buf.toString('utf8').split('\n');
    if (digest(digest(user)+digest(assistant))!==row.hash) throw Error('Source changed');
    return [JSON.parse(user),JSON.parse(assistant)];
  } finally { closeSync(fd); }
}
