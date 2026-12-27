import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { makeSandbox, silent } from './helpers.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createChat, chatPaths, saveChat, loadChat, keepChatTranscript, isUnsaved, deleteChat, appendChatTranscript, readChatTranscript, writeUnsaved } from '../src/chats.mjs';
import { recoverInterrupted } from '../src/web/recover.mjs';
import { exportPack, importPack } from '../src/transfer.mjs';

function fixture() {
  const {root,env}=makeSandbox({apply:false});
  const cfg=initAcm({log:silent,env});
  return {root,cfg,fresh:()=>createChat(cfg,{cwd:root})};
}
const entry=text=>({role:'user',text,ts:new Date().toISOString()});

test('R6-01 preserve buffered lines when both writes fail during delete',()=>{
  const {cfg,fresh}=fixture();
  const {id}=fresh();
  const a=fs.appendFileSync, w=fs.writeFileSync;
  const fail=()=>{throw Object.assign(new Error('fake full disk'),{code:'ENOSPC'});};
  fs.appendFileSync=fail;
  fs.writeFileSync=(file,...args)=>String(file).includes('.add-')?fail():w(file,...args);
  syncBuiltinESMExports();
  let refused=false;
  try {
    keepChatTranscript(cfg,id,[entry('pending')]);
    assert.ok(isUnsaved(cfg,id));
    try { deleteChat(cfg,id); } catch(e) { if(!['ENOSPC',409].includes(e.code)&&e.status!==409) throw e; refused=true; }
  } finally { fs.appendFileSync=a; fs.writeFileSync=w; syncBuiltinESMExports(); }
  const held=isUnsaved(cfg,id);
  writeUnsaved();
  assert.ok(held || (refused && readChatTranscript(cfg,id).some(e=>e.text==='pending')),'buffer discarded after ENOSPC');
  assert.ok(refused);
});

test('R6-02 torn assistant line needs human review',async()=>{
  const {cfg,fresh}=fixture();
  const chat=fresh();
  chat.pendingTurn={turn:'r6',text:'one',at:Date.now()};
  saveChat(cfg,chat);
  fs.writeFileSync(chatPaths(cfg,chat.id).transcript,JSON.stringify({...entry('one'),turn:'r6'})+'\n{"role":"assistant","text":"part');
  assert.ok(!(await recoverInterrupted(cfg)).includes(chat.id));
  const got=loadChat(cfg,chat.id);
  assert.ok(got.pendingTurn || got.interrupted?.ask,'partial reply classified as complete');
});

test('R6-03 export must not show B without preceding A',async()=>{
  const {cfg,fresh,root}=fixture();
  const ids=[fresh().id,fresh().id];
  for(const id of ids) appendChatTranscript(cfg,id,[entry('old')]);
  const copy=fs.copyFileSync;
  let first,second,changed=false,file;
  fs.copyFileSync=(src,...args)=>{
    const result=copy(src,...args);
    const id=ids.find(x=>chatPaths(cfg,x).transcript===src);
    if(id&&!first){
      first=id; second=ids.find(x=>x!==id);
      setImmediate(()=>{
        appendChatTranscript(cfg,first,[entry('A')]);
        appendChatTranscript(cfg,second,[entry('B')]);
        changed=true;
      });
    }
    return result;
  };
  syncBuiltinESMExports();
  try { ({file}=await exportPack(cfg,join(root,'mixed'))); }
  catch(e){ if(e.status===409 && changed)return; throw e; }
  finally { fs.copyFileSync=copy; syncBuiltinESMExports(); }
  assert.ok(changed);
  const {env}=makeSandbox({apply:false});
  const other=initAcm({log:silent,env});
  await importPack(other,file,{env});
  const values=[first,second].map(id=>readChatTranscript(other,id).map(e=>e.text));
  assert.ok(!values[1].includes('B')||values[0].includes('A'),JSON.stringify(values));
});

test('R6-04 export preserves ambiguous legacy evidence or explicitly blocks',async()=>{
  const {cfg,fresh,root}=fixture();
  const {id}=fresh();
  const msg=entry('same');
  appendChatTranscript(cfg,id,[msg]);
  const name=id+'.add-103-abcdef12';
  const left=join(cfg.hub,'chat-left');
  fs.mkdirSync(left,{recursive:true});
  const bytes=JSON.stringify(msg)+'\n';
  fs.writeFileSync(join(left,name),bytes);
  fs.utimesSync(join(left,name),10,10);
  readChatTranscript(cfg,id);
  const evidence=hub=>join(hub,'chat-left','doubt',name);
  assert.equal(fs.readFileSync(evidence(cfg.hub),'utf8'),bytes);
  let file;
  try { ({file}=await exportPack(cfg,join(root,'legacy'))); }
  catch(e){ if(e.status===409 && e.message.includes(id))return; throw e; }
  const {env}=makeSandbox({apply:false});
  const other=initAcm({log:silent,env});
  await importPack(other,file,{env});
  assert.ok(fs.existsSync(evidence(other.hub)),'legacy evidence left behind');
  assert.equal(fs.readFileSync(evidence(other.hub),'utf8'),bytes);
});
