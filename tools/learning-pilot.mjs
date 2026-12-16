// Local source pilot. No desktop installation, update, schedule recovery or device pairing import.
import { join } from 'node:path';
import { homedir } from 'node:os';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';

const source = loadConfig();
const env = { ...process.env, ACM_HOME: join(homedir(),'.acm-learning-pilot'), ACM_LEARNING_PILOT:'1' };
if (!loadConfig(env)) {
  const cfg = initAcm({ env, adopt:false });
  for (const [name,p] of Object.entries(source?.profiles ?? {})) {
    if (!p.home || p.backend || p.enabled === false || !['claude','codex'].includes(p.provider)) continue;
    // Refer to CLI homes without copying credentials or syncing their managed files.
    cfg.profiles[name] = { provider:p.provider, home:p.home, enabled:true, priority:p.priority,
      base:true, setEnv:!p.base || !!p.setEnv, pilotReference:true };
  }
  saveConfig(cfg,env);
}
const {server,status} = createAcmServer({env,historyHub:source?.hub});
server.listen(43591,'127.0.0.1',()=>console.log('ACM learning pilot http://127.0.0.1:43591/'));
process.on('SIGINT',()=>{
  if (status().turns) return console.log('Waiting for active turns. Press Ctrl+C again when idle.');
  server.close(()=>process.exit(0));
});
