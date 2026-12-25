import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {makeSandbox,silent} from './helpers.mjs';
import {initAcm} from '../src/profiles.mjs';
import {loadConfig} from '../src/config.mjs';
import {createChat,loadChat,saveChat,deleteChat,listTrash,restoreChat,readChatTranscript,appendChatTranscript} from '../src/chats.mjs';
import {planExport} from '../src/transfer.mjs';
makeSandbox();
initAcm({log:silent});
const c=loadConfig(), cwd=join(c.hub,'old');
const fresh=()=>createChat(c,{cwd}).id;
const msg=text=>({role:'user',text});
function pending(id,n,...messages){
  const d=join(c.hub,'chat-left');
  mkdirSync(d,{recursive:true});
  writeFileSync(join(d,id+'.add-'+n+'-abcdef12'),messages.map(m=>JSON.stringify(m)+'\n').join(''));
}
test('R5-01 separate writes with equal content',()=>{
  const id=fresh();
  pending(id,100,msg('again'));
  pending(id,101,msg('again'));
  assert.equal(readChatTranscript(c,id).length,2);
});
test('R5-02 crash after first complete line of pending batch',()=>{
  const id=fresh();
  pending(id,102,msg('a'),msg('b'));
  writeFileSync(join(c.hub,'chats',id+'.jsonl'),JSON.stringify(msg('a'))+'\n');
  assert.deepEqual(readChatTranscript(c,id).map(m=>m.text),['a','b']);
});
test('R5-03 export before first chat read',()=>{
  const id=fresh();
  appendChatTranscript(c,id,[msg('old')]);
  pending(id,103,msg('pending'));
  const plan=planExport(c);
  const entry=plan.entries.find(e=>e.name==='acm/chats/'+id+'.jsonl');
  assert.match(readFileSync(entry.file,'utf8'),/pending/);
});
test('R5-04 restore follows later move despite slow clock',()=>{
  const id=fresh(), to=join(c.hub,'new');
  deleteChat(c,id);
  writeFileSync(join(c.hub,'projects.json'),JSON.stringify({moved:[{from:cwd,to,at:'2001-01-01T00:00:00.000Z'}]}));
  assert.equal(restoreChat(c,listTrash(c).find(x=>x.id===id).key).cwd,to);
});
test('R5-05 EOF while response still being prepared',()=>{
  const input=JSON.stringify({jsonrpc:'2.0',id:8,method:'ping'})+'\n'+JSON.stringify({jsonrpc:'2.0',id:9,method:'tools/call',params:{name:'wait',arguments:{seconds:1}}})+'\n';
  const p=spawnSync(process.execPath,['src/desktop-mcp.mjs'],{env:{...process.env,ACM_HOME:join(c.hub,'empty'),DISPLAY:':99'},input,encoding:'utf8',timeout:10000});
  assert.equal(p.status,0,p.stderr);
  assert.match(p.stdout,/"id":8/);
  assert.match(p.stdout,/"id":9/);
});
test('R5-06 one failed exit listener on process.exit fallback',()=>{
  const p=spawnSync(process.execPath,['--input-type=module','-e',`
    import {leave} from './src/leave.mjs';
    process.execve=undefined;
    process.on('exit',()=>{throw Error('fixture')});
    process.on('exit',()=>process.getBuiltinModule('fs').writeSync(1,'saved'));
    leave(7);
  `],{encoding:'utf8'});
  assert.deepEqual([p.stdout,p.status],['saved',7]);
});
import {recoverInterrupted} from '../src/web/recover.mjs';
test('R5-07 completed turn followed by 61 imported messages',async()=>{
  const id=fresh(), chat=loadChat(c,id);
  chat.pendingTurn={turn:'done',at:Date.now(),text:'finished'};
  saveChat(c,chat);
  appendChatTranscript(c,id,[{...msg('finished'),turn:'done'},{role:'assistant',turn:'done',text:'ok'},...Array.from({length:61},(_,i)=>msg(String(i)))]);
  await recoverInterrupted(c);
  assert.equal(readChatTranscript(c,id).length,63);
  assert.equal(loadChat(c,id).interrupted,undefined);
});
test('R5-08 older cut tail precedes a later pending append',()=>{
  const id=fresh();
  appendChatTranscript(c,id,[msg('prefix')]);
  pending(id,200,msg('later'));
  writeFileSync(join(c.hub,'chat-left',id+'.cut-4'),'abcD'+JSON.stringify(msg('earlier'))+'\n');
  assert.deepEqual(readChatTranscript(c,id).map(x=>x.text),['prefix','earlier','later']);
});
import {createDesktop} from '../src/desktop-mcp.mjs';
test('R5-09 grant changes while the fake window is being read',async()=>{
  let id='first';
  const calls=[];
  const desk=createDesktop({platform:'win32',env:{ACM_DESKTOP_GRANT:id},
    grant:()=>({now:'control',ids:[id]}),
    host:{async call(op){
      calls.push(op);
      if(op==='window') id='second';
      return {process:'fake',title:'fixture',foreground:true};
    }}});
  const result=await desk.call('focus_window',{hwnd:1});
  assert.ok(calls.includes('window'));
  assert.equal(calls.includes('focus'),false);
  assert.ok(result.isError);
});
