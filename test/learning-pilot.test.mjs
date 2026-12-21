import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { makeSandbox, silent } from './helpers.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createChat, appendChatTranscript } from '../src/chats.mjs';
import { learningTurn } from '../src/learning/client.mjs';
import { operate } from '../src/learning/store.mjs';
import { sendMessage } from '../src/orchestrator.mjs';

const {root} = makeSandbox();
const cfg = initAcm({log:silent});
const profiles = Object.keys(cfg.profiles);
const store = {hub:cfg.hub,profiles};
const cwd = join(root,'pilot');
const source = createChat(cfg,{cwd});
function teach(text) {
  appendChatTranscript(cfg,source.id,[{role:'user',text},{role:'assistant',text:'OK'}],learningTurn(cfg,source,text,profiles[0]));
  return operate(store,'tick');
}
operate(store,'settings',{...operate(store,'status').settings,profiles,mode:'balanced'});

test('P5 paired replay, fixed runner, 200 measured samples per arm',async()=>{
  teach('Từ nay trả lời ngắn gọn');
  const samples = [[],[]];
  const chats = [0,1].map(()=>createChat(cfg,{cwd,profile:profiles[0]}));
  let wins=0,ties=0,losses=0;
  for(let i=-10;i<200;i++) {
    const override=i%2===0;
    const request=(override?'Viết chi tiết về ':'Đánh giá ')+i;
    const pair=[];
    for(const arm of (i%2?[0,1]:[1,0])) {
      const start=performance.now();
      const result=await sendMessage(cfg,chats[arm],request,{learning:!!arm,runTurn:async({prompt,onEvent})=>{
        onEvent({type:'text',text:'ok'});
        if(i>=0) samples[arm].push(performance.now()-start);
        pair[arm]=prompt.includes('Trả lời ngắn gọn.')===!override;
        return {ok:true,text:'ok',vendorSessionId:'session-'+arm};
      }});
      assert.ok(result.ok);
    }
    if(i>=0) {
      if(pair[0]===pair[1]) ties++;
      else if(pair[1]) wins++;
      else losses++;
    }
  }
  const metrics=samples.map(times=>{
    times.sort((a,b)=>a-b);
    assert.equal(times.length,200);
    return {p50:times[99],p95:times[189]};
  });
  console.log(JSON.stringify({baseline:metrics[0],enabled:metrics[1],wins,ties,losses}));
  assert.deepEqual([wins,ties,losses],[100,100,0]);
});

test('P6 two synthetic weeks, resume after missed schedule, revoke and roll back',()=>{
  let data;
  do { data=operate(store,'tick'); } while(data.pending);
  assert.equal(teach('Đừng trả lời ngắn gọn nữa').lessons[0].state,'suspended');
  const now=Date.now();
  const next=now+7*86400000;
  operate(store,'tick',{},next);
  const pending=join(cfg.hub,'learning-v1','pending');
  const text='Từ nay trả lời bằng tiếng Việt';
  appendChatTranscript(cfg,source.id,[{role:'user',text},{role:'assistant',text:'OK'}],learningTurn(cfg,source,text,profiles[0]));
  const path=join(pending,readdirSync(pending)[0]);
  writeFileSync(path,JSON.stringify({...JSON.parse(readFileSync(path)),at:next}));
  operate(store,'tick',{},next);
  // a week is reported on the Monday after it, from 08:00: run between midnight and 08:00 on a Monday, the second
  // week would not be due yet. 8 hours later it is, whatever the time now (this failed on CI in UTC)
  const result=operate(store,'tick',{},next+7*86400000+8*3600000);
  assert.deepEqual(result.reports.map(r=>r.turns),[1,212]);
  assert.equal(result.reports[0].topics.length,1);
  const {mode,epoch,trial,muted,reports}=result.settings;
  assert.equal(mode,'balanced');
  operate(store,'settings',{epoch,trial,muted,reports,mode:'off',profiles});
  assert.equal(learningTurn(cfg,source,'Xem lại',profiles[0]),undefined);
});

test('P6 incompatible database rejected, restore from a closed copy',()=>{
  const file=join(cfg.hub,'learning-v1','memory.sqlite');
  const backup=join(root,'snapshot.sqlite');
  copyFileSync(file,backup);
  const db=new DatabaseSync(file);
  db.exec('PRAGMA user_version=99');
  db.close();
  assert.throws(()=>operate(store,'tick'),{status:409});
  copyFileSync(backup,file);
  const restored=operate(store,'status');
  assert.equal(restored.settings.mode,'off');
  assert.equal(restored.reports.length,2);
});
