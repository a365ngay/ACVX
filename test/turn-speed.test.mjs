import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, silent } from './helpers.mjs';
import { initAcm } from '../src/profiles.mjs';
import { getProfile } from '../src/config.mjs';
import { runTurn } from '../src/runners.mjs';
import { closeWarmCodex, warmCodexInfo } from '../src/codex-server.mjs';
import { appendChatTranscript, readChatTail, chatPaths } from '../src/chats.mjs';
import { prepareProfile } from '../src/mcp.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const profile = getProfile(cfg, 'codex-main');
const script = join(root, 'fake.mjs');
writeFileSync(script, `#!/usr/bin/env node
import {createInterface} from 'node:readline';
import {appendFileSync} from 'node:fs';
const out = x => console.log(JSON.stringify(x));
const path = process.cwd() + '/history.jsonl';
if (process.argv[2] !== 'app-server') {
  appendFileSync('calls','exec ');
  out({type:'item.completed',item:{type:'agent_message',text:'exec'}});out({type:'turn.completed'});process.exit(0);
}
for await (const line of createInterface({input:process.stdin})) {
  const {id,method,params:p} = JSON.parse(line);
  if (method === 'initialize') out({id,result:{}});
  if (method.startsWith('thread/')) {
    if (p.model === 'bad') {out({id,error:{message:'unsupported'}}); continue;}
    out({id,result:{thread:{id:p.threadId || 'abc',path},cwd:p.cwd,approvalPolicy:p.approvalPolicy,sandbox:{type:p.sandbox==='read-only'?'readOnly':'workspaceWrite'}}});
  }
  if (method !== 'turn/start') continue;
  const msg = p.input.at(-1).text;
  appendFileSync('calls',msg+' ');
  appendFileSync(path,'{}\\n');
  if (msg==='fail') process.exit(1);
  const turn={id:String(id),status:'completed'};
  out({id,result:{turn}});
  const emit=(method,params)=>out({method,params:{threadId:p.threadId,turnId:turn.id,...params}});
  emit('item/started',{item:{type:'commandExecution',command:'demo'}});
  if(msg==='wait')continue;
  emit('item/agentMessage/delta',{delta:msg});
  emit('item/completed',{item:{type:'agentMessage',text:msg}});
  emit('thread/tokenUsage/updated',{tokenUsage:{last:{inputTokens:10,cachedInputTokens:2,outputTokens:3,totalTokens:13},total:{inputTokens:100,outputTokens:30,cachedInputTokens:20}}});
  if(msg==='two')emit('thread/tokenUsage/updated',{tokenUsage:{last:{inputTokens:20,cachedInputTokens:4,outputTokens:6,totalTokens:26},total:{inputTokens:120,outputTokens:36,cachedInputTokens:24}}});
  emit('turn/completed',{turn});
}
`, { mode: 0o755 });
const bin = process.platform === 'win32' ? join(root, 'test.cmd') : script;
if (bin !== script) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake.mjs" %*\r\n');
Object.assign(cfg.providers.codex, { bin, appServer: true });
const chat = (prompt, extra = {}) => runTurn({ cfg, profile, prompt, cwd: root, inject: {},
  settings:{ sandbox:'read-only',extraArgs:[] }, vendorSessionId:'abc', ...extra });
const pid = () => warmCodexInfo()[0]?.pid;
test('Codex reuses one process, isolates sandbox and detects external changes', async t => {
  t.after(closeWarmCodex);
  const previews=[];
  const a=await chat('one',{vendorSessionId:null,onPreview:x=>previews.push(x)});
  assert.equal(a.text,'one');
  assert.deepEqual(previews,['one']);
  assert.deepEqual(a.tokens,{input:8,cached:2,output:3});
  const first=pid();
  assert.ok(first);
  const second = await chat('two');
  assert.equal(second.text,'two');
  assert.deepEqual(second.tokens,{input:24,cached:6,output:9});
  assert.equal(second.context.used,26);
  assert.equal(pid(),first);
  appendFileSync(join(root,'history.jsonl'),'external');
  await chat('three');
  assert.notEqual(pid(),first);
  const next=pid();
  await chat('four',{settings:{sandbox:'workspace-write',extraArgs:[]}});
  assert.notEqual(pid(),next);
});
test('Codex refreshes on model changes and honors the process limit', async t => {
  t.after(closeWarmCodex);
  await chat('hello');
  const first = pid();
  await chat('changed', { settings: { sandbox: 'read-only', model: 'next', extraArgs: [] } });
  assert.ok(pid());
  assert.notEqual(first, pid());
  const off = structuredClone(cfg);
  off.providers.codex.keepWarm.max = 0;
  assert.equal((await chat('zero', { cfg: off })).text, 'zero');
  assert.equal(pid(), undefined);
  off.providers.codex.appServer = false;
  assert.equal((await chat('disabled', { cfg: off })).text, 'exec');
});

test('Codex falls back before dispatch only and aborts active requests', async t => {
  t.after(closeWarmCodex);
  assert.equal((await chat('test',{settings:{sandbox:'read-only',model:'bad',extraArgs:[]}})).text,'exec');
  assert.equal((await chat('fail')).ok,false);
  assert.ok(readFileSync(join(root,'calls'),'utf8').endsWith('exec fail '));
  const ctl=new AbortController();
  const r=await chat('wait',{signal:ctl.signal,onEvent:e=>{if(e.type==='tool')ctl.abort();}});
  assert.equal(r.error.kind,'aborted');
  assert.equal(pid(),undefined);
});
test('a folder Codex notes as trusted by itself does not cost the kept process; your own change does', async () => {
  const own = { name: 'own', provider: 'codex', home: join(root, 'own') }; // a home this test can write to
  mkdirSync(own.home);
  const config = join(own.home, 'config.toml');
  const was = 'model = "x"\n';
  writeFileSync(config, was);
  const trust = (name, level = 'trusted') => `\n[projects.'c:\\${name}']\ntrust_level = "${level}"\n`;
  const { vendorSessionId } = await chat('trust one', { profile: own });
  const go = async (text) => { writeFileSync(config, text); await chat('trust again', { profile: own, vendorSessionId }); return pid(); };
  const kept = pid();
  assert.ok(kept);
  assert.equal(await go(was + trust('a')), kept, 'Codex wrote down a new folder');
  assert.equal(await go(was + trust('a') + trust('b')), kept, 'and another chat one more');
  const second = await go(was + trust('a', 'untrusted') + trust('b'));
  assert.notEqual(second, kept, 'you took the trust away');
  const third = await go(`${was}${trust('a')}approval_policy = "never"\n`);
  assert.notEqual(third, second, 'a setting next to it is yours');
  assert.notEqual(await go(`${was}# mine\n`), third);
  closeWarmCodex();
});
test('chat cursor invalidates after rewrite and returns missed entries only',()=>{
  appendChatTranscript(cfg,'test',[{text:'one'}]);
  assert.deepEqual(readChatTail(cfg,'test',1),{entries:[],total:1});
  appendChatTranscript(cfg,'test',[{text:'two'}]);
  assert.deepEqual(readChatTail(cfg,'test',1),{entries:[{text:'two'}],total:2});
  writeFileSync(chatPaths(cfg,'test').transcript,'{"text":"new"}\n');
  assert.equal(readChatTail(cfg,'test',2).total,1);
});
test('turn sync detects registry and config edits',()=>{
  const prepare=()=>prepareProfile(cfg,profile,{forTurn:true});
  prepare();prepare();
  cfg.mcp.servers.demo={command:'demo',targets:['codex']};
  assert.ok(prepare().changed.includes('+demo'));
  prepare();
  writeFileSync(join(profile.home,'config.toml'),'# changed\n');
  assert.ok(prepare().changed.includes('+demo'));
});
