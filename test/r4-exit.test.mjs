import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const url = new URL('../src/leave.mjs',import.meta.url);
test('R4-03: pending transcript after an exit listener throws', {skip:!existsSync(url)||!process.execve||process.platform==='win32'},t=>{
  const hub = mkdtempSync(join(tmpdir(),'r4-'));
  t.after(()=>rmSync(hub,{recursive:true,force:true}));
  const script = `
    import { leave } from ${JSON.stringify(url.href)};
    import { keepChatTranscript, chatPaths } from ${JSON.stringify(new URL('./chats.mjs',url).href)};
    import {mkdirSync,rmdirSync} from 'node:fs';
    const cfg = {hub:process.argv[1]}, file = chatPaths(cfg,'abcdef12').transcript;
    if (process.argv[2]==='fault') process.once('exit',()=>{throw Error('fixture')});
    mkdirSync(file);
    keepChatTranscript(cfg,'abcdef12',[{role:'user',text:'pending'}]);
    rmdirSync(file);
    leave(0);`;
  for(const mode of ['control','fault']){
    const r = spawnSync(process.execPath,['--input-type=module','-e',script,hub,mode],{encoding:'utf8',timeout:5000});
    if(mode==='fault') assert.match(r.stderr,/fixture/);
    const file = join(hub,'chats','abcdef12.jsonl');
    assert.ok(existsSync(file),mode+' lost pending message, status '+r.status+' '+r.stderr);
    assert.match(readFileSync(file,'utf8'),/pending/);
    rmSync(file);
  }
});

test('R4-04: drain mobile MCP responses to a slow reader before exit', async () => {
  const {spawn} = await import('node:child_process');
  const {fileURLToPath} = await import('node:url');
  const {once} = await import('node:events');
  const p = spawn(process.execPath,[fileURLToPath(new URL('../src/mobile-mcp.mjs',import.meta.url))],{timeout:12000});
  const closed = once(p,'close');
  let out = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data',s=>{out+=s;});
  p.stdout.pause();
  const n = 12000;
  p.stdin.end(Array.from({length:n},(_,id)=>JSON.stringify({id,jsonrpc:'2.0',method:'ping'})+'\n').join(''));
  setTimeout(()=>p.stdout.resume(),1500);
  const [status] = await closed;
  assert.equal(status,0);
  assert.equal(out.split('\n').length-1,n);
});
