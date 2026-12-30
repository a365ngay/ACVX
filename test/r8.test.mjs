import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {repoFor,neverRecorded} from '../src/checkpoint.mjs';
import {isOld} from '../src/web/public/quota-view.js';

test('R8-01 index written before first ref is still an unfinished snapshot', t=>{
  const root=mkdtempSync(join(tmpdir(),'acvx-r8-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cfg={hub:join(root,'hub')}, cwd=join(root,'work');
  mkdirSync(cwd);
  const dir=repoFor(cfg,cwd);
  const git=(...args)=>execFileSync('git',args,{cwd,env:{...process.env,HOME:root,GIT_CONFIG_NOSYSTEM:'1',GIT_DIR:dir,GIT_WORK_TREE:cwd}});
  git('init','-q');
  writeFileSync(join(cwd,'a'),'a');
  git('add','-A','.');
  assert.equal(git('for-each-ref','refs/acm/latest').length,0);
  assert.equal(neverRecorded(cfg,cwd),true);
});
test('R8-02 clock rolled back one day must not yield fresh quota',()=>{
  const now=Date.UTC(2026,11,30);
  assert.equal(isOld({fetchedAt:now+86400000},null,now),true);
});
