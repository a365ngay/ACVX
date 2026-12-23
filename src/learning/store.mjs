import { DatabaseSync } from 'node:sqlite';
import { closeSync, existsSync, mkdirSync, openSync, readSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { writeJsonAtomic } from '../fsx.mjs';
import { root, blockSource, excluded, project } from './client.mjs';
import { detect, rules, safe, week, weekId } from './policy.mjs';
import { conversation, ownLimit, ownText, sensitive, unsafe } from './ai.mjs';
import { available, historicalEntries, inspectHistory } from './history.mjs';
import { candidateText, signals } from './agent.mjs';
import { trialStats } from '../team-experience.mjs';

const day = 86400000;
const dailyLimit = 100;
const empty = () => ({ mode:'off', profiles:[], muted:[], epoch:0, reports:true, trial:false, ai:false });
const group = key => rules[key]?.[2] ?? key;
const fail = (status=422) => { throw Object.assign(new Error('Invalid learning request'),{status}); };
const sql = String.raw;
const schema = sql`
  CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS agent_budget(day TEXT PRIMARY KEY, calls INTEGER DEFAULT 0, input INTEGER DEFAULT 0, output INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, chat TEXT, scope TEXT, profile TEXT, at INTEGER, applied TEXT, shadow INTEGER);
  CREATE INDEX IF NOT EXISTS events_time ON events(at);
  CREATE TABLE IF NOT EXISTS applications(event TEXT, lesson INTEGER, version INTEGER, shadow INTEGER,
    PRIMARY KEY(event,lesson), FOREIGN KEY(event) REFERENCES events(id) ON DELETE CASCADE);
  CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY, failures INTEGER);
  CREATE TABLE IF NOT EXISTS ai_turns(event TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    offset INTEGER, bytes INTEGER, state TEXT, retry INTEGER DEFAULT 0, ready INTEGER DEFAULT 0, lease TEXT, reason TEXT);
  CREATE INDEX IF NOT EXISTS ai_ready ON ai_turns(state,ready);
  CREATE TABLE IF NOT EXISTS history_refs(event TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    source TEXT, hash TEXT, original_time INTEGER);
  CREATE INDEX IF NOT EXISTS history_source ON history_refs(source,original_time);
  CREATE TABLE IF NOT EXISTS corrections(event TEXT, lesson INTEGER, previous TEXT,
    PRIMARY KEY(event,lesson), FOREIGN KEY(event) REFERENCES events(id) ON DELETE CASCADE);
  CREATE TABLE IF NOT EXISTS lessons(id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT, key TEXT, state TEXT,
    version INTEGER DEFAULT 1, changed INTEGER, until INTEGER, UNIQUE(scope,key));
  CREATE TABLE IF NOT EXISTS evidence(event TEXT, lesson INTEGER, chat TEXT, explicit INTEGER, at INTEGER,
    PRIMARY KEY(event,lesson));
  CREATE INDEX IF NOT EXISTS evidence_lesson ON evidence(lesson);
  CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, lesson INTEGER, version INTEGER, action TEXT, at INTEGER);
  CREATE TABLE IF NOT EXISTS ai_details(lesson INTEGER PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
    content TEXT, trigger TEXT, kind TEXT);
  CREATE TABLE IF NOT EXISTS reports(week TEXT PRIMARY KEY, data TEXT);
  -- turns a deleted lesson came from: going through them again must not bring it back
  CREATE TABLE IF NOT EXISTS places(event TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE, offset INTEGER);
  CREATE TABLE IF NOT EXISTS forgotten(source TEXT, offset INTEGER, PRIMARY KEY(source,offset));
  -- a comparison you turned on: the lessons a turn could have had, and whether its chat was given them
  CREATE TABLE IF NOT EXISTS compared(event TEXT REFERENCES events(id) ON DELETE CASCADE, lesson INTEGER, shown INTEGER, PRIMARY KEY(event,lesson));
  CREATE TABLE IF NOT EXISTS costs(event TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE, fresh INTEGER);
  CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, payload TEXT, at INTEGER);
  PRAGMA user_version=1;
`;

function readEntries(cfg, event) {
  const {offset,bytes,chat} = event;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > 2_000_000) return [];
  const fd = openSync(join(cfg.hub,'chats',chat+'.jsonl'),'r');
  try {
    const buf = Buffer.alloc(bytes);
    if (readSync(fd,buf,0,bytes,offset) !== bytes) return [];
    return buf.toString('utf8').trim().split('\n').map(line => JSON.parse(line));
  } finally { closeSync(fd); }
}

/** What a power cut can leave in its place is no database: kept beside, and learning starts again, switched off. */
function setAside(file) {
  if (!statSync(file,{throwIfNoEntry:false})?.size) return;
  const head = Buffer.alloc(16);
  const fd = openSync(file,'r');
  try { readSync(fd,head,0,16,0); } finally { closeSync(fd); }
  if (head.toString('latin1') !== 'SQLite format 3\0') renameSync(file,file+'.damaged');
}

export function operate(cfg, op, body = {}, now = Date.now()) {
  const dir = root(cfg);
  const file = join(dir,'memory.sqlite');
  if (!existsSync(file) && ['status','progress'].includes(op)) return {dailyLimit,settings:empty(), lessons:[], reports:[], pending:0, blocked:[], audit:[]};
  const reading = ['progress','newest'].includes(op);
  if (!reading) for (const name of ['pending','blocked']) mkdirSync(join(dir,name),{recursive:true,mode:0o700});
  setAside(file);
  const db = new DatabaseSync(file,{readOnly:reading});
  const run = (query,...args) => db.prepare(query).run(...args);
  const all = (query,...args) => db.prepare(query).all(...args);
  const one = (query,...args) => db.prepare(query).get(...args);
  const processed = [];
  try {
    const pendingFiles=()=>readdirSync(join(dir,'pending')).filter(name=>/^(?:\d{13}-)?[a-f0-9-]{36}$/.test(name));
    function progress() {
      const aiStats=one(`SELECT count(*) FILTER (WHERE state='pending') pending,
        count(*) FILTER (WHERE state='failed') failed,count(*) FILTER (WHERE state='done') done FROM ai_turns WHERE event NOT LIKE 'history:%'`);
      const history=one(`SELECT count(*) total,count(*) FILTER (WHERE state='pending') pending,
        count(*) FILTER (WHERE lease IS NOT NULL AND ready>?) running,
        min(ready) FILTER (WHERE state='pending' AND lease IS NULL) nextReady,
        count(*) FILTER (WHERE state='done') done,count(*) FILTER (WHERE state='failed') failed,
        count(*) FILTER (WHERE state='skipped') skipped FROM ai_turns WHERE event LIKE 'history:%'`,now);

      history.lessons=one(`SELECT count(DISTINCT e.lesson) n FROM evidence e JOIN lessons l ON e.lesson=l.id
        WHERE e.event LIKE 'history:%' AND l.state NOT IN ('rejected','suspended')`).n;
      history.issues=all(`SELECT e.profile,a.reason,a.state,count(*) n FROM ai_turns a JOIN events e ON e.id=a.event
        WHERE a.event LIKE 'history:%' AND a.state IN ('pending','failed') AND a.reason IS NOT NULL
        GROUP BY e.profile,a.reason,a.state`);
      return {aiStats,history};
    }
    if (op==='progress') {
      db.exec('PRAGMA busy_timeout=1500; BEGIN');
      const settings=JSON.parse(one('SELECT value FROM settings')?.value??'null')??empty();
      const budget=one('SELECT * FROM agent_budget WHERE day=?',weekId(new Date(now)))??{calls:0,input:0,output:0};
      return {settings,budget,dailyLimit,pending:pendingFiles().length,...progress()};
    }
    // When the last was written down of what goes along with these folders (op 'move').
    if (op==='newest') {
      db.exec('PRAGMA busy_timeout=1500');
      return {at:Math.max(0,...body.scopes.map(project).flatMap(s=>[one('SELECT max(at) t FROM events WHERE scope=?',s).t,one('SELECT max(changed) t FROM lessons WHERE scope=?',s).t]))};
    }
    let scan;
    if (op==='previewHistory' || op==='importHistory') {
      if (!one("SELECT name FROM sqlite_master WHERE name='settings'")) fail(409);
      const existing=JSON.parse(one('SELECT value FROM settings')?.value??'{}');
      scan=inspectHistory(cfg,existing,body,now,op==='importHistory');
      if (op==='previewHistory') return {chats:scan.chats,skipped:scan.skipped};
    }
    db.exec('PRAGMA busy_timeout=2500; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; BEGIN IMMEDIATE');
    if (one('PRAGMA user_version').user_version > 1) fail(409);
    db.exec(schema);
    const settings = JSON.parse(one('SELECT value FROM settings')?.value ?? 'null') ?? empty();
    // Local inference consent never authorizes a provider call. Preserve the old backlog.
    if (settings.ai && !settings.agentConsent) {
      settings.ai=false;
      settings.historyPaused=true;
      settings.epoch++;
      settings.floor=settings.epoch;
      db.exec("DELETE FROM ai_turns WHERE event NOT LIKE 'history:%'");
    }
    const dayKey=weekId(new Date(now));
    if (op==='tick' && body.scheduled && settings.mode!=='off' && new Date(now).getHours()>=8 && settings.autoDay!==dayKey) {
      settings.autoDay=dayKey;
      settings.batchAt=now;
    }
    if (op==='tick' && body.scheduled && !settings.batchAt) return {settings};
    run('DELETE FROM agent_budget WHERE day<>?',dayKey);
    run('INSERT OR IGNORE INTO agent_budget(day) VALUES(?)',dayKey);
    if (scan && settings.epoch!==body.epoch) fail(409);
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail();
    const change = (id,state,until=null) => {
      run('UPDATE lessons SET state=?, version=version+1, changed=?, until=? WHERE id=?',state,now,until,id);
      run('INSERT INTO audit(lesson,version,action,at) SELECT id,version,state,? FROM lessons WHERE id=?',now,id);
    };
    function purge() {
      run('DELETE FROM evidence WHERE event NOT IN (SELECT id FROM events)');
      run('DELETE FROM lessons WHERE id NOT IN (SELECT lesson FROM evidence)');
      run('DELETE FROM audit WHERE lesson NOT IN (SELECT id FROM lessons)');
      db.exec('DELETE FROM reports; DELETE FROM receipts; DELETE FROM applications WHERE lesson NOT IN (SELECT id FROM lessons); DELETE FROM corrections WHERE lesson NOT IN (SELECT id FROM lessons)');
    }
    if (op === 'settings') {
      if (body.epoch !== settings.epoch) fail(409);
      if (Object.keys(body).some(k=>!['mode','profiles','reports','epoch','trial','muted','ai','agentConsent','anyAgent','compare'].includes(k))) fail();
      if (body.ai===true && body.agentConsent!==true) fail();
      if (body.agentConsent!==undefined && body.agentConsent!==body.ai) fail();
      if (body.ai!==undefined && typeof body.ai!=='boolean') fail();
      if (body.anyAgent!==undefined && typeof body.anyAgent!=='boolean') fail();
      if (body.compare!==undefined && typeof body.compare!=='boolean') fail();
      if (!['off','shadow','balanced'].includes(body.mode) || !Array.isArray(body.profiles) ||
          body.profiles.some(p=>!cfg.profiles.includes(p)) || typeof body.reports !== 'boolean' ||
          typeof body.trial !== 'boolean' || !Array.isArray(body.muted) ||
          body.muted.some(p=>typeof p!=='string'||!p||p.length>2048)) fail();
      const invalidate = body.mode !== settings.mode || (body.ai!==undefined && body.ai!==!!settings.ai) ||
        settings.profiles.some(p=>!body.profiles.includes(p)) ||
        body.muted.some(p=>!settings.muted.includes(p));
      Object.assign(settings,body,{epoch:settings.epoch+1});
      settings.agentConsent=!!settings.ai;
      if (invalidate) {
        delete settings.batchAt;
        settings.floor=settings.epoch;
        db.exec("DELETE FROM ai_turns WHERE event NOT LIKE 'history:%'");
        db.exec("UPDATE ai_turns SET lease=NULL,ready=0 WHERE state='pending'");
        settings.historyPaused=true;
      }
      if (!settings.trial) for (const r of all("SELECT id FROM lessons WHERE state='trial'")) change(r.id,'candidate');
    }
    if (op === 'forget') {
      if (body.all === true && body.epoch === settings.epoch) {
        db.exec('DELETE FROM events; DELETE FROM attempts; DELETE FROM forgotten');
        settings.failed = 0;
        Object.assign(settings,empty(),{epoch:settings.epoch+1});
        settings.floor=settings.epoch;
      } else if (/^[0-9a-f]{8}$/.test(body.chat)) {
        blockSource(cfg,body.chat);
        run('DELETE FROM events WHERE chat=?',body.chat);
      } else fail();
      purge();
    }
    if (op === 'restore') {
      if (!/^[0-9a-f]{8}$/.test(body.chat)) fail();
      run('DELETE FROM events WHERE chat=?',body.chat);
      purge();
      settings.epoch++;
      settings.floor=settings.epoch;
    }
    const blocked = readdirSync(join(dir,'blocked'));
    for (const chat of blocked) {
      if (run('DELETE FROM events WHERE chat=?',chat).changes) purge();
    }
    if (op==='tick' || op==='status' || op==='finishAI' || op==='decisions') {
      const sources=all('SELECT DISTINCT h.source,e.scope FROM history_refs h JOIN events e ON e.id=h.event');
      for (const source of sources) {
        if (source.source.startsWith('main:') && !cfg.historyHub) continue;
        if (!available(cfg,source.source,source.scope)) {
          run('DELETE FROM events WHERE id IN (SELECT event FROM history_refs WHERE source=?)',source.source);
          purge();
        }
      }
    }
    let added=0;
    if (op==='importHistory') {
      for (const item of scan.jobs.sort((a,b)=>a.ts-b.ts || a.offset-b.offset)) {
        if (item.key.startsWith('local:') && one(`SELECT 1 FROM ai_turns a JOIN events e ON a.event=e.id
          WHERE e.chat=? AND a.offset=? AND e.id NOT LIKE 'history:%'`,item.chat,item.offset)) continue;
        if (one('SELECT 1 FROM forgotten WHERE source=? AND offset=?',item.key,item.offset)) continue;
        if (!run("INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,'[]',1)",item.id,item.chat,item.scope,item.profile,now).changes) continue;
        run('INSERT INTO history_refs VALUES(?,?,?,?)',item.id,item.key,item.hash,item.ts);
        run("INSERT INTO ai_turns(event,offset,bytes,state) VALUES(?,?,?,'pending')",item.id,item.offset,item.bytes);
        added++;
      }
      if (added) { settings.historyPaused=false; settings.batchAt=now; }
      settings.historyVersion=randomUUID();
    }
    // Local maintenance only. Preserve decisions and the daily call counter.
    if (op==='distillHistory') {
      if (body.epoch!==settings.epoch || !settings.historyPaused || !settings.agentConsent ||
          !settings.ai || settings.mode==='off') fail(409);
      for (const r of all(`SELECT DISTINCT l.id FROM lessons l JOIN evidence e ON e.lesson=l.id
          WHERE l.state='candidate' AND l.version=1 AND l.key LIKE 'ai:%' AND e.event LIKE 'history:%'`))
        change(r.id,'suspended');
      db.exec(`UPDATE ai_turns SET state='pending',retry=0,ready=0,reason=NULL,lease=NULL WHERE event LIKE 'history:%' AND NOT EXISTS
        (SELECT 1 FROM history_refs h JOIN forgotten f ON f.source=h.source AND f.offset=ai_turns.offset WHERE h.event=ai_turns.event)`);
      settings.historyVersion=randomUUID();
    }
    if (op==='controlHistory') {
      if (body.epoch!==settings.epoch || !['pause','resume','clear','retry','run'].includes(body.action)) fail();
      if (['resume','retry'].includes(body.action) && (!settings.agentConsent || !settings.ai || settings.mode==='off')) fail();
      if (body.action==='run' && settings.mode==='off') fail();
      if (body.action!=='run') settings.historyPaused=['pause','clear'].includes(body.action);
      if (['run','resume','retry'].includes(body.action)) settings.batchAt=now;
      settings.historyVersion=randomUUID();
      if (body.action==='clear') {
        db.exec('DELETE FROM events WHERE id IN (SELECT event FROM history_refs)');
        purge();
      } else if (body.action==='pause') {
        db.exec("UPDATE ai_turns SET lease=NULL,ready=0 WHERE event LIKE 'history:%' AND state='pending'");
      } else if (body.action==='retry') {
        db.exec("UPDATE ai_turns SET state='pending',retry=0,ready=0 WHERE event LIKE 'history:%' AND state='failed'");
      }
    }
    const isOwn = id => one('SELECT kind FROM ai_details WHERE lesson=?',id)?.kind==='own';
    const place = to => typeof to!=='string' || !to || to.length>2048 ? fail() : to==='*'?'*':project(to);
    const roomFor = scope => { if (one(`SELECT count(*) n FROM lessons l JOIN ai_details d ON d.lesson=l.id WHERE d.kind='own' AND l.scope=?`,scope).n>=ownLimit) fail(); };
    // A project's folder is another one now: what was learned there, and what you wrote down, goes along.
    // `before`: when it moved. What is newer belongs to a project that uses the old folder since; asked twice, nothing more moves.
    if (op === 'move') {
      const before=body.before??Number.MAX_SAFE_INTEGER;
      if (!Number.isSafeInteger(before)) fail();
      for (const pair of Array.isArray(body.pairs)?body.pairs:fail()) {
        const [from,to]=[place(pair?.from),place(pair?.to)];
        if (from==='*' || to==='*' || from===to) fail();
        run('UPDATE events SET scope=? WHERE scope=? AND at<?',to,from,before);
        run('UPDATE OR IGNORE lessons SET scope=? WHERE scope=? AND changed<?',to,from,before);
        // the new folder has the same one: this one is not told to whoever uses the old folder next
        for (const {id} of db.prepare("SELECT id FROM lessons WHERE scope=? AND changed<? AND state='active'").all(from,before)) change(id,'suspended');
        settings.muted=[...new Set(settings.muted.map(p=>p===from?to:p))];
      }
    }
    // Your own words. Kept as a lesson whose evidence is that you wrote it, so versions before 1.7.0 read the store too.
    if (op === 'remember') {
      const text=ownText(body.text);
      const scope=place(body.scope);
      if (!text) fail();
      const old=body.replaces;
      if (old && one('SELECT version FROM lessons WHERE id=?',old.id)?.version!==old.version) fail(409);
      const same=one(`SELECT l.id,l.state FROM lessons l JOIN ai_details d ON d.lesson=l.id WHERE d.kind='own' AND l.scope=? AND d.content=?`,scope,text);
      if (same) { if (same.state!=='active') change(same.id,'active'); }
      else {
        roomFor(scope);
        const event='own:'+randomUUID();
        run("INSERT INTO events VALUES(?,'',?,'',?,'[]',1)",event,scope,now);
        const {lastInsertRowid:id}=run("INSERT INTO lessons(scope,key,state,changed) VALUES(?,?,'active',?)",scope,'ai:'+createHash('sha256').update(event).digest('hex'),now);
        run("INSERT INTO ai_details VALUES(?,?,'','own')",id,text);
        run('INSERT INTO evidence VALUES(?,?,?,1,?)',event,id,'',now);
        run("INSERT INTO audit(lesson,version,action,at) VALUES(?,1,'active',?)",id,now);
      }
      if (old) change(old.id,'suspended');
    }
    if (op === 'decisions') {
      const {requestId,items} = body;
      if (!/^[\da-f-]{36}$/i.test(requestId) || !Array.isArray(items) || !items.length || items.length>100) fail();
      const receipt = one('SELECT payload FROM receipts WHERE id=?',requestId);
      if (receipt && receipt.payload!==JSON.stringify(items)) fail(409);
      if (!receipt) {
        const groups = new Set();
        for (const item of items) {
          if (!Number.isSafeInteger(item?.id) || !Number.isSafeInteger(item.version)) fail();
          const {id,version,action} = item;
          const row = one('SELECT * FROM lessons WHERE id=?',id);
          if (!row || row.version!==version) fail(409);
          if (items.length>1 && (!safe(row.key) || action!=='approve' || row.state!=='candidate')) fail();
          if (!['approve','reject','suspend','later','delete','edit'].includes(action)) fail();
          if (action==='edit') {
            // only what was learned in words of its own; the built-in rules stay as they are
            const own=isOwn(id);
            const text=own?ownText(item.text):typeof item.text==='string'?item.text.trim():'';
            if (!one('SELECT 1 FROM ai_details WHERE lesson=?',id) || !text || (!own && (text.length<12 || text.length>180 || sensitive.test(text) || unsafe.test(text)))) fail();
            const scope=item.scope===undefined?row.scope:place(item.scope);
            if (scope!==row.scope) {
              if (own) roomFor(scope);
              if (one('SELECT 1 FROM lessons WHERE scope=? AND key=?',scope,row.key)) fail(409);
              run('UPDATE lessons SET scope=? WHERE id=?',scope,id);
            }
            run('UPDATE ai_details SET content=? WHERE lesson=?',text,id);
            change(id,row.state,row.until);
            continue;
          }
          if (action==='approve') {
            const slot = JSON.stringify([row.scope,group(row.key)]);
            if (groups.has(slot)) fail();
            groups.add(slot);
            for (const other of all("SELECT * FROM lessons WHERE scope=? AND state IN ('active','trial') AND id<>?",row.scope,id))
              if (group(other.key)===group(row.key)) change(other.id,'suspended');
          }
          if (action==='delete') {
            run(`INSERT OR IGNORE INTO forgotten SELECT h.source,a.offset FROM evidence e JOIN history_refs h ON h.event=e.event
              JOIN ai_turns a ON a.event=e.event WHERE e.lesson=?`,id);
            run(`INSERT OR IGNORE INTO forgotten SELECT 'local:'||e.chat,p.offset FROM evidence e JOIN places p ON p.event=e.event WHERE e.lesson=?`,id);
            run(`UPDATE ai_turns SET state='skipped',lease=NULL WHERE event IN (SELECT event FROM evidence WHERE lesson=?)`,id);
            run('DELETE FROM lessons WHERE id=?',id);
            for (const table of ['evidence','audit','applications','corrections','compared']) run(`DELETE FROM ${table} WHERE lesson=?`,id);
            continue;
          }
          change(id,{approve:'active',reject:'rejected',suspend:'suspended',later:'later'}[action],action==='later'?now+7*day:null);
        }
        run('INSERT INTO receipts VALUES(?,?,?)',requestId,JSON.stringify(items),now);
      }
    }
    function learn(event, entries) {
      if (!entries.length || entries.at(-1).cut || entries[0].resumed) return;
      if (!run('INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?,?)',event.id,event.chat,event.scope,event.profile,event.at,
        JSON.stringify(event.ids),+!event.apply).changes) return;
      run('INSERT OR IGNORE INTO places VALUES(?,?)',event.id,event.offset);
      for (const [i,id] of event.ids.entries())
        run('INSERT OR IGNORE INTO applications VALUES(?,?,?,?)',event.id,id,event.versions?.[i]??1,+!event.apply);
      for (const [list,shown] of [[event.compare?.shown,1],[event.compare?.held,0]])
        for (const id of Array.isArray(list)?list:[]) run('INSERT OR IGNORE INTO compared VALUES(?,?,?)',event.id,id,shown);
      const spent=entries.at(-1).tokens;
      if (event.compare && spent) run('INSERT OR IGNORE INTO costs VALUES(?,?)',event.id,(spent.input||0)+(spent.output||0));
      if (settings.ai && !entries.some(e=>e.attachments?.length || e.answers?.length)) {
        const useful=entries.some(e=>e.role==='user' && e.text?.length>=12 && !detect(e.text));
        run('INSERT INTO ai_turns(event,offset,bytes,state) VALUES(?,?,?,?)',
          event.id,event.offset,event.bytes,useful?'pending':'context');
      }
      for (const e of entries) {
        if (e.role!=='user' || e.resumed || e.attachments?.length || e.answers?.length) continue;
        const signal = detect(e.text);
        if (!signal) continue;
        const {key,explicit,global} = signal;
        const scope = global?'*':event.scope;
        if (signal.revoke) {
          const previous = one("SELECT id FROM lessons WHERE scope=? AND key=? AND state IN ('active','trial')",scope,key);
          if (previous) change(previous.id,'suspended');
          continue;
        }
        run("INSERT OR IGNORE INTO lessons(scope,key,state,changed) VALUES(?,?,'candidate',?)",scope,key,event.at);
        const row = one('SELECT * FROM lessons WHERE scope=? AND key=?',scope,key);
        if (row.state==='rejected') continue;
        run('INSERT OR IGNORE INTO evidence VALUES(?,?,?,?,?)',event.id,row.id,event.chat,+explicit,event.at);
        if (signal.corrected) {
          const previous = one('SELECT id FROM events WHERE chat=? AND scope=? AND at<=? AND id<>? ORDER BY at DESC,rowid DESC LIMIT 1',
            event.chat,event.scope,event.at,event.id);
          run('INSERT OR IGNORE INTO corrections VALUES(?,?,?)',event.id,row.id,previous?.id??null);
          // A repeated correction following a trial is a reason to stop the trial, not to reinforce it.
          if (row.state==='trial' && previous && one('SELECT 1 FROM applications WHERE event=? AND lesson=? AND shadow=0',previous.id,row.id))
            change(row.id,'suspended');
        }
        const count = one('SELECT count(DISTINCT chat) n FROM evidence WHERE lesson=?',row.id).n;
        const conflict = all("SELECT * FROM lessons WHERE scope=? AND state IN ('active','trial') AND id<>?",scope,row.id)
          .filter(other => group(other.key)===group(key));
        if (explicit || count>=2) for (const other of conflict) change(other.id,'suspended');
        if (row.state!=='candidate' || conflict.length || settings.mode!=='balanced' || !safe(key)) continue;
        if (explicit) change(row.id,'active');
        else if (settings.trial && count>=2) change(row.id,'trial',now+7*day);
      }
    }
    const pending = join(dir,'pending');
    const files = pendingFiles().sort();
    const cutoff=body.scheduled && op==='tick'?settings.batchAt:Number.MAX_SAFE_INTEGER;
    const eligibleFiles=files.filter(name=>!/^\d{13}-/.test(name) || Number(name.slice(0,13))<=cutoff);
    if (op==='tick' && settings.mode!=='off') {
      for (const name of eligibleFiles.slice(0,20)) {
        const path = join(pending,name);
        let event, entries;
        try {
          event = JSON.parse(readFileSync(path,'utf8'));
          if (event.id===name && /^[a-f0-9]{8}$/.test(event.chat) &&
              event.epoch >= (settings.floor??0) && event.epoch<=settings.epoch &&
              settings.profiles.includes(event.profile) && !settings.muted.includes(event.scope) &&
              !excluded(cfg,event.chat) && existsSync(join(cfg.hub,'chats',event.chat+'.json'))) entries = readEntries(cfg,event);
        } catch {
          run('INSERT INTO attempts VALUES(?,1) ON CONFLICT(id) DO UPDATE SET failures=failures+1',name);
          if (one('SELECT failures FROM attempts WHERE id=?',name).failures<3) continue;
          settings.failed = (settings.failed??0)+1;
        }
        run('DELETE FROM attempts WHERE id=?',name);
        if (entries) learn(event,entries);
        processed.push(path);
      }
    }
    if (op==='forget' && body.all) processed.push(...files.map(f=>join(pending,f)));
    for (const r of all("SELECT * FROM lessons WHERE state IN ('trial','later')")) {
      if (r.until<=now || (r.state==='trial' && one('SELECT count(*) n FROM events,json_each(events.applied) WHERE shadow=0 AND value=? AND at>=?',r.id,r.changed).n>=5))
        change(r.id,'candidate');
    }
    run("DELETE FROM lessons WHERE state='candidate' AND changed<?",now-30*day);
    run('DELETE FROM evidence WHERE lesson NOT IN (SELECT id FROM lessons)');
    run('DELETE FROM events WHERE at<? AND id NOT IN (SELECT event FROM evidence)',now-90*day);
    run('DELETE FROM receipts WHERE at<?',now-90*day);
    let job;
    // The source account goes first; with anyAgent any other signed-in agent may analyze it.
    const runners=profile=>!cfg.agents?[]:settings.anyAgent?[profile,...Object.keys(cfg.agents).filter(n=>n!==profile)]
      .filter(n=>Object.hasOwn(cfg.agents,n)):Object.hasOwn(cfg.agents,profile)?[profile]:[];
    const enabled = settings.ai && settings.agentConsent && settings.mode!=='off';
    run("DELETE FROM ai_turns WHERE event IN (SELECT id FROM events WHERE at<? AND id NOT LIKE 'history:%')",now-7*day);
    if (op==='tick' && enabled && one('SELECT calls FROM agent_budget').calls<dailyLimit && !one("SELECT 1 FROM ai_turns WHERE lease IS NOT NULL AND ready>?",now)) {
      for (let scan=0;scan<12 && !job;scan++) {
        const row=one(`SELECT a.event,e.chat,e.scope,e.profile,e.at FROM ai_turns a JOIN events e ON e.id=a.event
          WHERE state='pending' AND ready<=? AND e.at<=? AND (?=0 OR a.event NOT LIKE 'history:%')
          ORDER BY a.event LIKE 'history:%',e.at,e.rowid LIMIT 1`,now,cutoff,Number(!!settings.historyPaused));
        if (!row) break;
        if (cfg.agents && row.event.startsWith('history:')) {
          // Only selected, independently verified turns of this account may share a prompt.
          const batch=all(`SELECT a.event,e.chat,e.scope,a.offset,a.bytes,h.source,h.hash
            FROM ai_turns a JOIN events e ON e.id=a.event JOIN history_refs h ON h.event=e.id
            WHERE e.chat=? AND e.scope=? AND e.profile=? AND a.state='pending' AND a.ready<=? AND e.at<=?
            ORDER BY a.offset LIMIT 64`,row.chat,row.scope,row.profile,now,cutoff);
          const sources=new Map();
          if (runners(row.profile).length && settings.profiles.includes(row.profile) &&
              !settings.muted.includes(row.scope) && !excluded(cfg,row.chat)) {
            for (const entry of batch) {
              try {
                const [user]=historicalEntries(cfg,entry);
                const part=conversation([[user]])[0];
                if (part && user.profile===row.profile) sources.set(part.text,entry.event);
              } catch { /* Skip missing or changed sources. */ }
            }
          }
          const parts=signals([...sources.keys()].map(text=>({role:'user',text})))
            .map(text=>({role:'user',text,event:sources.get(text)}));
          const lease=randomUUID();
          const selected=new Set(parts.map(p=>p.event));
          for (const entry of batch) {
            if (selected.has(entry.event)) run('UPDATE ai_turns SET lease=?,ready=? WHERE event=?',lease,now+120000,entry.event);
            else run("UPDATE ai_turns SET state='skipped',lease=NULL WHERE event=?",entry.event);
          }
          if (parts.length) {
            run('UPDATE agent_budget SET calls=calls+1');
            job={event:parts[0].event,lease,parts,profile:row.profile,runners:runners(row.profile)};
          }
          continue;
        }
        const historic=row.event.startsWith('history:');
        const history=all(`SELECT e.chat,e.scope,a.offset,a.bytes,h.source,h.hash FROM ai_turns a JOIN events e ON e.id=a.event
          LEFT JOIN history_refs h ON h.event=e.id
          WHERE e.chat=? AND e.scope=? AND e.profile=? AND (h.event IS NOT NULL)=?
          AND e.rowid<=(SELECT rowid FROM events WHERE id=?)
          ORDER BY e.rowid DESC LIMIT 4`,row.chat,row.scope,row.profile,+historic,row.event);
        let parts=[];
        try {
          const turns=history.reverse().map(entry=>historic?historicalEntries(cfg,entry):readEntries(cfg,entry));
          if (conversation(turns.slice(-1)).some(p=>p.role==='user')) parts=conversation(turns);
        } catch { /* Gone or unreadable source. Never infer from incomplete history. */ }
        if (cfg.agents) {
          const current=candidateText(parts);
          if (!current || current!==parts.findLast(p=>p.role==='user')?.text || !runners(row.profile).length) parts=[];
        }
        if (parts.length && !excluded(cfg,row.chat) && settings.profiles.includes(row.profile) && !settings.muted.includes(row.scope)) {
          const lease=randomUUID();
          run('UPDATE ai_turns SET lease=?,ready=? WHERE event=?',lease,now+120000,row.event);
          run('UPDATE agent_budget SET calls=calls+1');
          job={event:row.event,lease,parts,profile:row.profile,runners:runners(row.profile)};
        } else run("UPDATE ai_turns SET state='skipped', lease=NULL WHERE event=?",row.event);
      }
    }
    if (op==='finishAI' && enabled) {
      const row=one(`SELECT a.retry,e.* FROM ai_turns a JOIN events e ON e.id=a.event
        WHERE event=? AND lease=? AND state='pending' AND ready>?`,body.event,body.lease,now);
      if (row && !excluded(cfg,row.chat) && settings.profiles.includes(row.profile) && !settings.muted.includes(row.scope)) {
        const retry=body.failure==='paused'?row.retry:row.retry+1;
        const state=body.skipped?'skipped':body.failure?(retry>=2?'failed':'pending'):'done';
        if (body.usage) run('UPDATE agent_budget SET input=input+?,output=output+?',body.usage.input,body.usage.output);
        const members=all(`SELECT e.id,e.at FROM events e JOIN ai_turns a ON e.id=a.event
          WHERE a.lease=? AND e.chat=? AND e.profile=? AND e.scope=?`,body.lease,row.chat,row.profile,row.scope);
        run('UPDATE ai_turns SET state=?,retry=?,ready=?,lease=NULL,reason=? WHERE lease=?',
          state,retry,now+Math.max(1,retry)*60000,body.failure??null,body.lease);
        const ai=body.result;
        if (ai && !body.failure && ai.key.startsWith('ai:')) {
          run("INSERT OR IGNORE INTO lessons(scope,key,state,changed) VALUES(?,?,'candidate',?)",row.scope,ai.key,now);
          const target=one('SELECT id,state FROM lessons WHERE scope=? AND key=?',row.scope,ai.key);
          if (target.state!=='rejected') {
            run('INSERT OR IGNORE INTO ai_details VALUES(?,?,?,?)',target.id,ai.lesson,ai.trigger,ai.type);
            for (const source of members) {
              if (body.sources && !body.sources.includes(source.id)) continue;
              run('INSERT OR IGNORE INTO evidence VALUES(?,?,?,?,?)',source.id,target.id,row.chat,0,source.at);
            }
            if (ai.type==='correction') run('INSERT OR IGNORE INTO corrections VALUES(?,?,NULL)',row.id,target.id);
            if (!row.id.startsWith('history:')) run('DELETE FROM reports WHERE week=?',weekId(week(row.at)));
          }
        }
      }
    }
    const {aiStats,history}=progress();
    history.added=added;
    const lessons = all(sql`SELECT l.*, d.content, d.trigger, d.kind, group_concat(DISTINCT e.chat) sources, count(*) signals,
      max(e.explicit) explicit FROM lessons l JOIN evidence e ON e.lesson=l.id
      LEFT JOIN ai_details d ON d.lesson=l.id
      GROUP BY l.id ORDER BY l.scope='*', l.changed DESC, l.id DESC`)
      .map(r=>({...r,own:r.kind==='own',sources:r.sources.split(',').filter(Boolean),safe:safe(r.key),text:r.content??rules[r.key][0],english:r.content??rules[r.key][1]}));
    /*
     * Chats with a lesson against chats without it, for each lesson compared: in how many you had to say the
     * same again, or correct the agent, after it could have applied; and what else those chats show. A chat
     * counts once, however long it is. The verdict is trialStats' (three looks, fixed beforehand).
     */
    function comparison() {
      const rows=all(`SELECT c.lesson,e.chat,min(e.at) first,min(c.shown) low,max(c.shown) shown,avg(k.fresh) fresh
        FROM compared c JOIN events e ON e.id=c.event LEFT JOIN costs k ON k.event=e.id JOIN lessons l ON l.id=c.lesson
        GROUP BY c.lesson,e.chat HAVING low=max(c.shown) ORDER BY first`);
      const files=new Map();
      const marks=(chat,first)=>{
        if (!files.has(chat)) {
          let list=[];
          try { list=JSON.parse(readFileSync(join(cfg.hub,'chats',chat+'.json'),'utf8')).checkpoints??[]; } catch { /* Gone: nothing to add. */ }
          files.set(chat,list);
        }
        const later=files.get(chat).filter(cp=>Date.parse(cp.at)>=first);
        return {undone:later.some(cp=>cp.undone),failed:later.some(cp=>cp.checks?.at?.(-1)?.exit>0)};
      };
      const by=new Map();
      for (const r of rows) {
        const again=!!one('SELECT 1 FROM evidence WHERE lesson=? AND chat=? AND at>?',r.lesson,r.chat,r.first);
        const corrected=!!one('SELECT 1 FROM corrections c JOIN events e ON e.id=c.event WHERE e.chat=? AND e.at>?',r.chat,r.first);
        if (!by.has(r.lesson)) by.set(r.lesson,[]);
        by.get(r.lesson).push({...r,again,corrected,...marks(r.chat,r.first)});
      }
      const side=list=>({chats:list.length,again:list.filter(r=>r.again).length,corrected:list.filter(r=>r.corrected).length,
        undone:list.filter(r=>r.undone).length,failed:list.filter(r=>r.failed).length,
        fresh:list.some(r=>r.fresh!==null)?Math.round(list.filter(r=>r.fresh!==null).reduce((n,r)=>n+r.fresh,0)/list.filter(r=>r.fresh!==null).length):null});
      return [...by].map(([lesson,list])=>{
        const stats=trialStats(list.map(r=>({trial:{id:lesson,shown:!!r.shown},firstPass:!r.again&&!r.corrected})),lesson);
        return {lesson,shown:side(list.filter(r=>r.shown)),held:side(list.filter(r=>!r.shown)),verdict:stats.verdict,next:stats.next,looked:list.length>=40};
      });
    }
    const pendingCount = files.length-processed.length;
    let waiting=false;
    if (op==='tick' && body.scheduled && eligibleFiles.length===processed.length) {
      const next=enabled && one(`SELECT min(a.ready) due FROM ai_turns a JOIN events e ON e.id=a.event
        WHERE a.state='pending' AND e.at<=? AND (?=0 OR a.event NOT LIKE 'history:%')`,cutoff,+!!settings.historyPaused);
      if (!job && (next?.due==null || one('SELECT calls FROM agent_budget').calls>=dailyLimit)) {
        settings.lastBatch=now;
        delete settings.batchAt;
      }
      waiting=!job && (next?.due>now || !!one('SELECT 1 FROM ai_turns WHERE lease IS NOT NULL AND ready>?',now));
    }
    if (op==='tick' && settings.reports && settings.mode!=='off' && !pendingCount) {
      const end = week(now);
      const due = new Date(end);
      due.setHours(8);
      if (now < +due) end.setDate(end.getDate()-7);
      for (let i=0; i<12; i++) {
        const from = new Date(end);
        from.setDate(end.getDate()-7);
        const id = weekId(from);
        if (one('SELECT week FROM reports WHERE week=?',id)) {
          end.setTime(+from);
          continue;
        }
        const rows = all("SELECT chat,shadow,applied FROM events WHERE at>=? AND at<? AND id NOT LIKE 'history:%' AND id NOT LIKE 'own:%'",+from,+end);
        if (rows.length) {
          const summary = {week:id, turns:rows.length, chats:new Set(rows.map(r=>r.chat)).size,
            suggested:rows.filter(r=>!r.shadow && r.applied!=='[]').length,
            observed:rows.filter(r=>r.shadow && r.applied!=='[]').length,
            corrections:one("SELECT count(DISTINCT event) n FROM corrections JOIN events ON event=events.id WHERE at>=? AND at<? AND event NOT LIKE 'history:%'",+from,+end).n,
            learned:one("SELECT count(DISTINCT lesson) n FROM evidence WHERE at>=? AND at<? AND event NOT LIKE 'history:%' AND event NOT LIKE 'own:%'",+from,+end).n,
            topics:all("SELECT lesson,count(DISTINCT chat) chats FROM evidence WHERE at>=? AND at<? AND event NOT LIKE 'history:%' AND event NOT LIKE 'own:%' GROUP BY lesson ORDER BY chats DESC,lesson DESC LIMIT 3",+from,+end),
            changes:all('SELECT lesson,action,version FROM audit WHERE at>=? AND at<? ORDER BY id DESC LIMIT 20',+from,+end),
            repeated:one("SELECT count(*) n FROM (SELECT lesson FROM evidence WHERE at>=? AND at<? AND event NOT LIKE 'history:%' GROUP BY lesson HAVING count(DISTINCT chat)>1)",+from,+end).n};
          run('INSERT INTO reports VALUES(?,?)',id,JSON.stringify(summary));
          run('DELETE FROM reports WHERE week NOT IN (SELECT week FROM reports ORDER BY week DESC LIMIT 12)');
        }
        end.setTime(+from);
      }
    }
    const compared = op==='tick'||op==='finishAI' ? [] : comparison();
    const reports = all('SELECT data FROM reports ORDER BY week DESC').map(r=>JSON.parse(r.data));
    const audit = all('SELECT lesson,version,action,at FROM audit ORDER BY id DESC LIMIT 50');
    settings.revision = randomUUID();
    run('INSERT OR REPLACE INTO settings VALUES(1,?)',JSON.stringify(settings));
    const active = lessons.filter(r=>['active','trial'].includes(r.state) && !settings.muted.includes(r.scope))
      .map(({id,scope,key,version,until,sources,content,trigger,explicit})=>({id,scope,key,version,content,trigger,explicit,until:until??Number.MAX_SAFE_INTEGER,sources}));
    // Serialize publication with SQLite writers. Missing snapshots always disable injection.
    const snapshot = join(dir,'active.json');
    if (existsSync(snapshot)) unlinkSync(snapshot);
    db.exec('COMMIT');
    db.exec('BEGIN IMMEDIATE');
    if (one('SELECT value FROM settings').value===JSON.stringify(settings)) {
      const latest = reports.find(r=>r.learned || r.repeated || r.changes?.length);
      writeJsonAtomic(snapshot,{...settings,active,weekly:settings.mode!=='off' && settings.reports ? latest?.week : null});
    }
    db.exec('COMMIT');
    for (const path of processed) try { unlinkSync(path); } catch { /* idempotent replay */ }
    if (op==='restore' && blocked.includes(body.chat)) unlinkSync(join(dir,'blocked',body.chat));
    return {dailyLimit,settings,lessons,compared,reports,audit,aiStats,budget:one('SELECT * FROM agent_budget'),history,job,waiting,pending:pendingCount,blocked:blocked.filter(id=>op!=='restore'||id!==body.chat)};
  } finally { db.close(); }
}
