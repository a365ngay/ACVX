import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, utimesSync, renameSync, unlinkSync, statSync } from 'node:fs';
import { makeSandbox, silent } from './helpers.mjs';
import { initAcm } from '../src/profiles.mjs';
import { chatsDir, createChat, chatPaths, cutChatTranscript } from '../src/chats.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { importSession } from '../src/sessions.mjs';
import { syncChatFromNative } from '../src/native-sync.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const time = 1700000000;
function replace(file, bytes) {
  writeFileSync(file, bytes);
  utimesSync(file, time, time);
}

test('R7-01 scheduler must contain a failed chat directory read', () => {
  const app = createAcmServer({token:'fake', runTurn:async()=>assert.fail()});
  const dir = chatsDir(cfg);
  renameSync(dir, dir+'.held');
  try {
    writeFileSync(dir,'temporarily unavailable');
    assert.doesNotThrow(()=>app.tickSchedules());
  } finally { unlinkSync(dir); renameSync(dir+'.held', dir); }
});

test('R7-02 rewind refuses an in-place edit with preserved size and mtime', () => {
  const {id} = createChat(cfg,{cwd:cfg.hub});
  const file = chatPaths(cfg,id).transcript;
  const old = '{"role":"user","text":"AAA"}\n{"role":"assistant","text":"end"}\n';
  const fresh = old.replace('AAA','BBB');
  replace(file,old);
  assert.throws(()=>cutChatTranscript(cfg,id,1,{check:()=>replace(file,fresh)}),{status:409});
  assert.equal(readFileSync(file,'utf8'),fresh);
});

test('R7-03 native sync detects a new message even when padding shrinks',async()=>{
  const {chat}=await importSession(cfg,'11111111-2222-3333-4444-555555555555');
  const f=chat.imported.file;
  const base=readFileSync(f,'utf8')+'\n';
  const line=JSON.stringify({type:'user',message:{role:'user',content:'new'}})+'\n';
  replace(f,base+' '.repeat(line.length-1)+'\n');
  assert.equal(await syncChatFromNative(cfg,chat),0);
  const before=statSync(f);
  replace(f,base+line);
  assert.equal(statSync(f).size,before.size);
  assert.equal(statSync(f).mtimeMs,before.mtimeMs);
  const n=await syncChatFromNative(cfg,chat);
  if (!n) assert.equal(await syncChatFromNative(cfg,chat,{force:true}),1);
  assert.equal(n,1);
});

import { saveChat } from '../src/chats.mjs';
import { mkdtempSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('R7-04 unattended scheduled turn must stop if its checkpoint fails', async t=>{
  const calls=[];
  const app=createAcmServer({token:'fake',ensure:async(_,b)=>b,
    fetchImpl:async()=>{throw Error('offline')},
    runTurn:async()=>{calls.push(1);return {ok:true,text:'done'}}});
  await new Promise(ok=>app.server.listen(0,'127.0.0.1',ok));
  t.after(async()=>{await app.stopAll();app.server.close()});
  const chat=createChat(cfg,{cwd:mkdtempSync(join(tmpdir(),'r7-'))});
  chat.schedules=[{id:'s1',prompt:'edit',kind:'interval',every:60,enabled:true,nextAt:1}];
  saveChat(cfg,chat);
  const d=join(cfg.hub,'checkpoints');
  if(existsSync(d)) renameSync(d,d+'.held');
  try {
    writeFileSync(d,'store unavailable');
    assert.equal(app.tickSchedules().length,1);
    while(app.status().turns) await new Promise(ok=>setImmediate(ok));
    assert.equal(calls.length,0);
  } finally {unlinkSync(d);if(existsSync(d+'.held')) renameSync(d+'.held',d)}
});
