import { learningText } from './learning-text.js';

export async function learningSettings(panel, { h, api, guard, chat, lang, askYes, openLimits }) {
  const t = (a,b,...values) => learningText(lang,a,b,...values);
  const dates = {vi:'vi-VN',en:'en-US'}[lang] ?? lang;
  let xpData = Promise.resolve([]);
  let limits = Promise.resolve([]); // what you set in the open chat
  let draft = ''; // what you are writing down, kept over a refresh
  let kind = 'all'; // which experience the list shows: all | mine | team
  const hint = text => h('p',{class:'hint'},text);
  const row = (...items) => h('div',{class:'learn-row'},...items);
  const section = (title,...items) => h('section',{},h('h3',{},title),...items);
  const button = (label,fn,primary=false) => h('button',{type:'button',class:'btn small'+(primary?' primary':''),
    onclick:()=>guard(fn)},label);
  const check = (label,box) => h('label',{},box,label);
  const load = async (path='status', body) => {
    const data = await api('learning/'+path,body?{method:path==='settings'?'PATCH':'POST',body}:{});
    if (!panel.isConnected) return;
    const {settings:s,profiles,lessons,reports,blocked,audit} = data;
    const mode = h('select',{'aria-label':t('Chế độ học','Learning mode')},
      ...[['off',t('Tắt','Off')],['shadow',t('Chỉ quan sát','Observe only')],['balanced',t('Tự áp dụng an toàn','Apply safe preferences')]]
        .map(([value,label])=>h('option',{value,selected:s.mode===value},label)));
    const boxes = profiles.map(name=>h('input',{type:'checkbox',value:name,checked:s.profiles.includes(name)}));
    const weekly = h('input',{type:'checkbox',checked:s.reports});
    const ai = h('input',{type:'checkbox',checked:!!s.ai});
    const trial = h('input',{type:'checkbox',checked:s.trial});
    const compare = h('input',{type:'checkbox',checked:!!s.compare});
    const anyAgent = h('input',{type:'checkbox',checked:!!s.anyAgent});
    const save = () => {
      const allowed = boxes.filter(b=>b.checked).map(b=>b.value);
      if (mode.value!=='off' && !allowed.length) throw Error(t('Hãy chọn tài khoản được phép học.','Select a profile first.'));
      return load('settings',{mode:mode.value,profiles:allowed,epoch:s.epoch,ai:ai.checked,agentConsent:ai.checked,anyAgent:anyAgent.checked,compare:compare.checked,trial:trial.checked,reports:weekly.checked,muted:s.muted});
    };
    const states = { active:t('Đang áp dụng','Active'),candidate:t('Đề xuất','Proposed'),later:t('Đã hoãn','Deferred'),
      trial:t('Đang thử','Trial'),rejected:t('Đã bỏ qua','Rejected'),suspended:t('Đã tạm ngưng','Suspended') };
    const decide = (rows,action,more={}) => load('decisions',{requestId:crypto.randomUUID(),items:rows.map(({id,version})=>({id,version,action,...more}))});
    const project = chat?.cwd && (/^[a-z]:/i.test(chat.cwd)?chat.cwd.toLowerCase():chat.cwd);
    /** Where something you want remembered counts: in one project, or in all of them. */
    const placePick = (now,here=project) => h('select',{'aria-label':t('Áp dụng cho','Applies to')},
      here?h('option',{value:here,selected:now===here},t('Chỉ dự án này','This project only')+' · '+here.split(/[\\/]/).filter(Boolean).at(-1)):null,
      h('option',{value:'*',selected:now==='*'||!here},t('Mọi dự án','All projects')));
    const refused = [t('Chưa lưu được. Cần {} đến {} ký tự và không chứa mật khẩu hay API key. Mỗi nơi giữ được tối đa 20 điều.',
      'Not saved. It needs {} to {} characters and no password or API key. Each place keeps up to 20 entries.',4,300)];
    /** Your own words for a lesson; nothing happens when you leave it as it was. */
    const reword = (now,min,max,save,{own=false,scope=null}={}) => {
      const why = h('p',{class:'warn-ink',role:'alert'});
      const box = h('textarea',{rows:4,maxlength:max,'aria-labelledby':'lesson-edit-title'});
      box.value = now;
      const where = scope?placePick(scope,scope==='*'?project:scope):null;
      const close = () => dlg.close();
      // a refused text stays in the box, with the reason shown
      const dlg = h('dialog',{class:'small-dialog','aria-labelledby':'lesson-edit-title'},
        h('form',{class:'dialog-form',onsubmit:e=>{e.preventDefault();const text=box.value.trim();
          (text===now&&(!where||where.value===scope)?Promise.resolve():save(text,where?.value)).then(close,()=>{why.textContent=own?refused[0]:t(
            'Chưa lưu được. Bài học cần {} đến {} ký tự, không có đường dẫn, khoá bí mật, lệnh hay quyền. Nếu bài học vừa đổi ở nơi khác, hãy đóng và làm mới.',
            'Not saved. A lesson needs {} to {} characters, with no paths, secrets, commands or permissions. If it was just changed elsewhere, close this and refresh.',min,max);});}},
          h('div',{class:'dialog-head'},h('h2',{id:'lesson-edit-title'},own?t('Sửa điều cần nhớ','Edit this memory'):t('Sửa nội dung bài học','Edit this lesson'))),
          h('label',{class:'field'},box),where,why,
          h('div',{class:'dialog-actions'},h('button',{type:'button',class:'btn',onclick:close},t('Huỷ','Cancel')),
            h('button',{type:'submit',class:'btn primary'},t('Lưu','Save')))));
      dlg.addEventListener('close',()=>dlg.remove());
      document.body.append(dlg);
      dlg.showModal();
      box.focus();
    };
    const card = r => {
      const active = ['active','trial'].includes(r.state);
      return h('article',{},h('span',{class:'learn-kind'},r.own?t('Bạn tự ghi','Written by you'):t('Từ chat của bạn','From your chats')),r.kind&&!r.own?hint(t('AI · Khi nhắc đến “','AI · Trigger “')+r.trigger+'”'):null,
        h('strong',{},t(r.text,r.english)),
        hint([states[r.state],r.scope==='*'?t('Mọi dự án','All projects'):r.scope,r.own?new Date(r.changed).toLocaleString(dates):r.signals+' '+t('tín hiệu','signals')].join(' · ')),
        row(active?button(t('Tạm tắt','Pause'),()=>decide([r],'suspend')):
          button(r.state==='suspended'?t('Bật lại','Turn on'):t('Duyệt','Approve'),()=>decide([r],'approve')),
          r.content?button(t('Sửa','Edit'),()=>reword(r.content,r.own?4:12,r.own?300:180,(text,scope)=>decide([r],'edit',{text,scope}),{own:r.own,scope:r.scope})):
            button(t('Viết lại','Rewrite'),()=>reword(t(r.text,r.english),4,300,(text,scope)=>load('remember',{text,scope,replaces:{id:r.id,version:r.version}}),{own:true,scope:r.scope})),
          r.state==='candidate'?button(t('Hoãn 7 ngày','Defer 7 days'),()=>decide([r],'later')):null,
          r.state!=='rejected'&&!r.own?button(t('Bỏ qua','Reject'),()=>decide([r],'reject')):null,
          button(t('Xoá','Delete'),async()=>await askYes(r.own?t('Xoá điều này khỏi bộ nhớ? Agent sẽ được báo ở tin nhắn tiếp theo.','Delete this from memory? Agents are told with your next message.'):t('Xoá bài học này và bằng chứng của nó? Chat gốc vẫn được giữ.','Delete this lesson and its evidence? Chats are kept.'))&&decide([r],'delete'))),
        h('details',{},h('summary',{},t('Bằng chứng','Evidence')),
          hint(r.own?t('Bạn tự ghi trên trang này. Không lấy từ chat nào.','You wrote this on this page. It comes from no chat.'):'Chat · '+r.sources.join(', ')),...audit.filter(a=>a.lesson===r.id).map(a=>hint(
            new Date(a.at).toLocaleString(dates)+' · v'+a.version+' · '+states[a.action]))));
    };
    /** Chats that had a lesson against chats that did not: counts first, a verdict only when there are enough. */
    const worthSection = (rows,config,all) => {
      const num = n => n===null?'—':n>=1000?(n/1000).toFixed(1)+'k':String(n);
      const side = (label,x) => h('tr',{},h('td',{},label),...[x.chats,x.again,x.corrected,x.undone,x.failed,num(x.fresh)].map(v=>h('td',{class:'num'},String(v))));
      const said = r => r.verdict==='confirmed_better'?t('Có ích: ít phải nhắc lại hoặc chỉnh lại hơn.','It helps: less to repeat or correct.'):
        r.verdict==='confirmed_worse'?t('Kém đi: phải nhắc lại hoặc chỉnh lại nhiều hơn. Nên tắt.','Worse: more to repeat or correct. Better turned off.'):
        r.looked?t('Chưa thấy khác biệt rõ.','No clear difference so far.'):
        t('Chưa đủ dữ liệu: mới {} chat, cần {} để xét lần đầu. Chưa kết luận gì.','Not enough data: {} chats so far, {} needed for a first look. No conclusion yet.',r.shown.chats+r.held.chats,40);
      return section(t('Bài học có giúp ích không','Do lessons help'),
        rows.length?null:hint(config.compare?t('Đang đo. Chưa có chat nào gặp bài học được suy ra.','Measuring. No chat has met an inferred lesson yet.'):
          t('Chưa có số liệu. Bật ô đo ở trên để bắt đầu; không bật thì mọi bài học đang bật vẫn được gửi như thường.','No numbers yet. Tick the box above to start; without it every lesson that is on is sent as usual.')),
        ...rows.map(r=>{
          const lesson=all.find(l=>l.id===r.lesson);
          return h('article',{},h('strong',{},lesson?t(lesson.text,lesson.english):''),
            h('div',{class:'speed-scroll'},h('table',{class:'stats-table'},
              h('thead',{},h('tr',{},h('th',{}),...[t('Số chat','Chats'),t('Phải nhắc lại','Said again'),t('Có chỉnh lại','Corrected'),t('Có hoàn tác','Undone'),t('Kiểm tra hỏng','Checks failed'),t('Token mới mỗi lượt','New tokens per turn')].map(x=>h('th',{class:'num'},x)))),
              h('tbody',{},side(t('Có gửi bài học','With the lesson'),r.shown),side(t('Không gửi','Without it'),r.held)))),
            hint(said(r)));
        }),
        rows.length?hint(t('Mỗi chat tính một lần, chia ngẫu nhiên. Token là số CLI báo, không kể phần đọc từ cache.','Each chat counts once, split at random. Tokens are what the CLI reports, without cache reads.')):null);
    };
    const candidates = lessons.filter(r=>r.state==='candidate').sort((a,b)=>b.sources.length-a.sources.length);
    const safe = candidates.filter(r=>r.safe && !candidates.some(o=>o.scope===r.scope &&
      ({short:'detail',detail:'short',vi:'en',en:'vi'})[r.key]===o.key));
    const current = lessons.filter(r=>['active','trial'].includes(r.state));
    const other = lessons.filter(r=>!current.includes(r)&&!candidates.includes(r));
    const report = r => h('article',{},h('strong',{},t('Tuần từ ','Week starting ')+r.week),
      row(...[[r.turns,t('lượt','turns')],[r.chats,'chat'],[r.suggested,t('lượt có gợi ý','prompt hints')],
        [r.observed,t('lượt quan sát','shadow matches')],[r.learned,t('bài ghi nhận','lessons seen')],[r.repeated,t('bài lặp lại','repeated lessons')],
        [r.corrections??0,t('lượt chỉnh lại','corrections')]]
        .map(([n,label])=>h('span',{},n+' '+label))),
      ...(r.topics??[]).map(topic=>{
        const lesson=lessons.find(l=>l.id===topic.lesson);
        return lesson?hint(topic.chats+' chat · '+t(lesson.text,lesson.english)):null;
      }),
      ...(r.changes??[]).map(change=>{
        const lesson=lessons.find(l=>l.id===change.lesson);
        return lesson?hint(states[change.action]+' · '+t(lesson.text,lesson.english)):null;
      }),
      hint(t('Lượt có gợi ý chưa chứng minh chất lượng đã tăng.','Prompt hints alone do not establish improvement.')));
    const muted = s.muted.includes(project);
    const blockedChat = blocked.includes(chat?.id);
    const live=h('div',{'aria-live':'polite'});
    const usage=hint('');
    const pendingTurns=hint('');
    const newTurns=hint('');
    const feedback=hint('');
    const controls=row();
    const showProgress=state=>{
      const {history:stats,settings:config,budget,aiStats}=state;
      if (budget) usage.textContent=t('Hôm nay · ','Today · ')+budget.calls+'/'+state.dailyLimit+
        t(' lượt gọi · ',' calls · ')+budget.input+t(' token vào · ',' input tokens · ')+budget.output+t(' token ra',' output tokens');
      pendingTurns.textContent=t('Lượt mới chờ xét · ','Queued turns · ')+(state.pending??0)+'   /   '+t('Lỗi đọc · ','Read failures · ')+(config.failed??0);
      newTurns.textContent=t('7 ngày qua · ','Last 7 days · ')+(aiStats?.done??0)+t(' đã phân tích · ',' analyzed · ')+
        (aiStats?.pending??0)+t(' đang chờ · ',' pending · ')+(aiStats?.failed??0)+t(' lỗi',' failed');
      const capped=budget?.calls>=state.dailyLimit;
      const reasons={quota:t('Hết hạn mức tài khoản','Account quota exhausted'),login:t('Cần đăng nhập','Sign-in required'),
        timeout:t('Quá thời gian','Timed out'),'invalid-json':t('Phản hồi sai định dạng','Invalid response'),
        unavailable:t('Agent không khả dụng','Agent unavailable')};
      const messages=(stats?.issues??[]).filter(x=>x.reason!=='paused').map(x=>
        x.profile+' · '+(reasons[x.reason]??reasons.unavailable)+' · '+x.n+
        (x.state==='pending'?t(' chờ thử lại',' awaiting retry'):t(' lỗi',' failed')));
      const label=config.mode==='off'||!config.ai?t('AI đang tắt','AI disabled'):
        stats?.pending && config.historyPaused?t('Lịch sử đang tạm dừng','History paused'):
        stats?.running?t('AI đang phân tích','AI analyzing'):
        capped?t('Đã đạt giới hạn hôm nay. Tiếp tục vào ngày mai.','Daily limit reached. Resumes tomorrow.'):
        stats?.nextReady>Date.now()?t('Đang chờ thử lại','Waiting to retry'):
        config.batchAt?t('Đang xử lý nền','Running in background'):
        stats?.pending?t('Chờ đợt tự động lúc 08:00','Waiting for the 08:00 run'):
        stats?.failed?t('Đã xét hết, còn lượt lỗi','Finished with errors'):
        stats?.total?t('Đã xét hết lịch sử đã nhập','Imported history processed'):t('Chưa nhập lịch sử','No history imported');
      const summary=stats?.total?[
        h('strong',{},(stats.total-stats.pending)+' / '+stats.total+t(' lượt đã xét',' processed')),
        hint([stats.done+t(' AI phân tích',' analyzed by AI'),stats.skipped+t(' đã lọc',' filtered'),
          stats.pending+t(' chờ',' pending'),stats.failed+t(' lỗi',' failed'),stats.lessons+t(' bài học',' lessons')].join(' · '))
      ]:[];
      const last=config.lastBatch?new Date(config.lastBatch).toLocaleString(dates):'';
      live.replaceChildren(...summary,hint(label),...messages.map(hint));
      if (last && !config.batchAt) live.append(hint(t('Đợt gần nhất · ','Last run · ')+last));
      const enabled=config.ai && config.mode!=='off' && config.profiles.length>0;
      const flags=[!!stats?.pending,!!stats?.failed,!!stats?.total,enabled,config.historyPaused,config.epoch,!!config.batchAt].join();
      if (controls.dataset.flags===flags) return;
      controls.dataset.flags=flags;
      const control=action=>load('controlHistory',{action,epoch:config.epoch});
      const buttons=[];
      if (config.mode!=='off' && !config.batchAt) buttons.push(button(t('Chạy ngay','Run now'),()=>control('run'),true));
      if (stats?.pending && enabled) buttons.push(button(config.historyPaused?t('Tiếp tục','Resume'):t('Tạm dừng','Pause'),
        ()=>control(config.historyPaused?'resume':'pause')));
      if (stats?.failed && enabled) buttons.push(button(t('Thử lại lượt lỗi','Retry failed'),()=>control('retry')));
      if (stats?.total) buttons.push(button(t('Quên phần đã nhập','Forget imported history'),async()=>await askYes(t(
        'Xóa hàng đợi và bài học chỉ dựa trên lịch sử đã nhập? Chat gốc vẫn được giữ.',
        'Remove the queue and lessons relying only on imported history? Original chats will be kept.'))&&control('clear')));
      controls.replaceChildren(...buttons);
    };
    showProgress(data);
    const history = () => {
      const stats=data.history;
      const enabled=s.ai && s.mode!=='off' && s.profiles.length>0;
      const source=h('select',{'aria-label':t('Kho hội thoại','Chat source')},
        data.hasMainHistory?h('option',{value:'main'},t('ACM chính','Main ACM')):null,
        h('option',{value:'local'},data.hasMainHistory?t('Bản thử','Pilot'):t('Máy này','This device')));
      const days=h('select',{'aria-label':t('Thời gian','Range')},...[7,30,90,0].map(n=>
        h('option',{value:n,selected:n===30},n?n+t(' ngày qua',' days'):t('Tất cả thời gian','All time'))));
      const preview=h('div',{class:'history-preview','aria-live':'polite'});

      const inspect=async()=>{
        const query={source:source.value,days:Number(days.value),epoch:s.epoch};
        preview.replaceChildren(hint(t('Đang kiểm tra lịch sử…','Checking chat history…')));
        const result=await api('learning/previewHistory',{method:'POST',body:query});
        if (query.source!==source.value || query.days!==Number(days.value)) return;
        const list=result.chats;
        if (!list.length) return preview.replaceChildren(hint(t('Không có lượt phù hợp với các tài khoản đã lưu.','No eligible turns for the saved profiles.')));
        const projects=h('select',{'aria-label':t('Lọc dự án','Filter project')},
          h('option',{value:''},t('Tất cả dự án','All projects')),
          ...[...new Set(list.map(c=>c.scope))].map(scope=>h('option',{value:scope},scope)));
        const choices=h('div',{class:'history-choices'});
        const count=h('span',{'aria-live':'polite'});
        const submit=button(t('Học từ chat đã chọn','Learn from selection'),async()=>{
          const selection=Object.fromEntries(rows.filter(r=>r.box.checked).map(r=>[r.key,r.signature]));
          submit.disabled=true;
          try { await load('importHistory',{...query,selection}); } finally { submit.disabled=false; }
        },true);
        const update=()=>{
          const selected=rows.filter(r=>r.box.checked);
          count.textContent=selected.length+' / '+rows.length+' chat · '+selected.reduce((sum,r)=>sum+r.count,0)+t(' lượt',' turns');
          submit.disabled=!selected.length;
        };
        const rows=list.map(c=>({...c,box:h('input',{type:'checkbox',onchange:update})}));
        const show=()=>{
          for (const r of rows) r.box.checked=false;
          choices.replaceChildren(...rows.filter(r=>!projects.value||r.scope===projects.value).map(r=>
            check([new Date(r.latest).toLocaleDateString(dates),r.scope,r.profiles.join(', '),r.key.split(':')[1],r.count+t(' lượt',' turns')].join(' · '),r.box)));
          update();
        };
        projects.onchange=show;
        preview.replaceChildren(row(projects,button(t('Chọn tất cả đang hiện','Select visible'),()=>{
          for (const r of rows) r.box.checked=choices.contains(r.box);
          update();
        }),button(t('Bỏ chọn','Clear selection'),show)),choices,row(submit,count),
        hint(t('Chỉ đọc chat gốc. Lượt trùng sẽ được bỏ qua.','Original chats are read-only. Duplicate turns are skipped.')));
        show();
      };
      source.onchange=days.onchange=()=>preview.replaceChildren();
      return section(t('Học từ lịch sử hội thoại','Learn from chat history'),
        hint(enabled?t('Chọn kho và thời gian để xem trước. Chỉ xét tài khoản đã lưu, bỏ qua lượt không rõ nguồn hoặc có tệp đính kèm.',
          'Preview chats for saved profiles. Turns with missing attribution or attachments are excluded.'):
          t('Chọn chế độ học, tài khoản và bật AI ở trên, sau đó lưu để xem trước lịch sử.',
            'Save an active mode, profiles and agent analysis above to preview history.')),
        enabled?row(source,days,button(t('Xem trước lịch sử','Preview history'),inspect)):null,preview,
        path==='importHistory'?hint(t('Đã thêm vào hàng đợi · ','Newly queued · ')+stats.added):null,
        hint(t('Tự chạy nền mỗi ngày lúc 08:00 theo giờ máy, hoặc khi mở ACM sau giờ này. Chạy ngay chỉ xét hàng đợi hiện có.',
          'Runs daily at 08:00 local time or when ACM opens afterward. Run now processes the current queue.')),
        live,controls,feedback);
    };
    /* One list for both kinds of experience: what you said in chats (learning/store.mjs) and what
     * agent teams found out (team-experience.mjs). Each stays in its own store. */
    const xpBox = h('div',{class:'team-xp','aria-live':'polite'});
    const xpTitle = h('h3',{},t('Bộ nhớ','Memory'));
    const verdicts = { helped:t('Giúp ích','Helped'), hurt:t('Gây hại','Hurt'), 'no effect':t('Không tác dụng','No effect'),
      confounded:t('Chưa tách được nguyên nhân','Confounded') };
    const confidence = { high:t('cao','high'), medium:t('vừa','medium'), low:t('thấp','low') };
    const judged = { tests:t('test','tests'), build:'build', undone:t('bạn đã hoàn tác','your undo'), review:t('agent review','the reviewer') };
    const pct = x => x==null?'—':Math.round(x*100)+'%';
    /** What the numbers say about a lesson, and when they say nothing. */
    const worth = s => {
      const alike = t(' Chỉ so với lần chạy cùng loại việc, cùng nền tảng.',' Compared only with runs of the same kind of task on the same platform.');
      const rates = t('đạt ngay lần đầu ','first-pass ')+pct(s.firstPass)+t(', không dùng thì ',', without it ')+pct(s.baseFirstPass)+
        ' ('+s.compared+' / '+s.baseRuns+t(' lần so được)',' comparable runs)');
      if (!s.verdict || s.verdict==='insufficient') return t('Chưa đủ bằng chứng · đã dùng ','Not enough evidence · used ')+s.used+t(' lần, so được ',' times, comparable ')+
        (s.compared??0)+' / '+s.baseRuns+t(' lần không dùng, cần ít nhất 3 / 3.',' without it, needs at least 3 / 3.')+alike;
      const tr = s.trial;
      if (s.verdict.startsWith('confirmed')) return (s.verdict==='confirmed_worse'?t('Thử có đối chứng: làm kém đi · ','Controlled trial: makes it worse · '):t('Thử có đối chứng: giúp ích · ','Controlled trial: helps · '))+
        t('đạt ngay lần đầu ','first-pass ')+pct(tr.firstPass)+t(', không dùng thì ',', without it ')+pct(tr.baseFirstPass)+' ('+tr.shown+' / '+tr.held+t(' lần)',' runs)')+'.';
      if (s.verdict==='confounded') return t('Chưa tách được nguyên nhân: phần lớn các lần dùng kèm bài học khác.','Cannot tell the cause: mostly used together with other lessons.')+alike;
      return ({better:t('Có vẻ giúp ích · ','Seems to help · '),suspected_worse:t('Nghi là kém hơn, chưa chứng minh · ','Suspected worse, not proven · '),similar:t('Không khác rõ · ','No clear difference · ')})[s.verdict]+rates+'.'+alike;
    };
    const drawXp = projects => {
      const remove = (key,id,ask) => guard(async () => {
        if (!await askYes(ask)) return;
        const projects = (await api('team-experience/'+encodeURIComponent(key)+'/'+encodeURIComponent(id),{method:'DELETE'})).projects ?? [];
        xpData = Promise.resolve(projects);
        drawXp(projects);
      });
      const mute = (key,id,on) => guard(async () => {
        const projects = (await api('team-experience/'+encodeURIComponent(key)+'/'+encodeURIComponent(id)+'/'+(on?'mute':'unmute'),{method:'POST'})).projects ?? [];
        xpData = Promise.resolve(projects);
        drawXp(projects);
      });
      const entry = (p,e) => h('article',{},h('span',{class:'learn-kind'},t('Từ nhóm agent','From agent teams')),
        e.lesson?h('strong',{},t('Khi ','When ')+e.lesson.cue+': '+e.lesson.lesson):
          h('strong',{},t('Chỉ có ghi nhận thay đổi, không rút ra bài học','Changes recorded, no lesson')),
        hint([p.project??t('Dự án không rõ','Unknown project'),new Date(e.at).toLocaleString(dates),e.lesson?t('Tin cậy ','Confidence ')+(confidence[e.lesson.confidence]??e.lesson.confidence):null,
          e.edits.length+t(' thay đổi',' changes'),e.source==='probe'?t('từ so sánh hai cách làm','from comparing two approaches'):t('từ vòng sửa','from a fix round')].filter(Boolean).join(' · ')),
        e.muted?h('p',{class:'hint warn'},e.muted.reason==='worse'?t('Đã tự tắt: các lần dùng bài học này đạt kém hơn các lần không dùng.','Muted automatically: runs using this lesson did worse than runs without it.'):
          t('Đã tắt, agent lập kế hoạch không thấy bài học này.','Muted. Planners do not see this lesson.')):null,
        e.lesson&&e.stats?.used?hint(worth(e.stats)):null,
        e.lesson&&e.stats?.used?hint(t('Kết quả dựa trên · ','Judged by · ')+Object.entries(e.by??{}).map(([k,n])=>(judged[k]??k)+' '+n).join(', ')):null,
        h('details',{},h('summary',{},t('Bằng chứng','Evidence')),
          e.request?hint(t('Yêu cầu · ','Request · ')+e.request):null,
          ...e.edits.map(x=>hint((verdicts[x.verdict]??x.verdict)+' · '+x.change+' → '+x.observed)),
          e.lesson?hint(t('Căn cứ · ','Basis · ')+e.lesson.evidence):null),
        row(e.lesson?button(e.muted?t('Bật lại','Turn on'):t('Tạm tắt','Pause'),()=>mute(p.key,e.id,!e.muted)):null,
          e.lesson?button(t('Sửa','Edit'),()=>reword(e.lesson.lesson,8,220,async text=>{
            const projects=(await api('team-experience/'+encodeURIComponent(p.key)+'/'+encodeURIComponent(e.id),{method:'PATCH',body:{lesson:text}})).projects??[];
            xpData=Promise.resolve(projects);
            drawXp(projects);
          })):null,
          button(t('Xoá','Delete'),()=>remove(p.key,e.id,t('Xoá kinh nghiệm này? Agent lập kế hoạch sẽ không thấy nó nữa.',
          'Delete this experience? Planners will no longer see it.')))));
      const team = projects.flatMap(p=>p.entries.map(e=>({at:e.at,here:p.project===project,on:!e.muted,lesson:!!e.lesson,node:()=>entry(p,e)})));
      const own = list => list.map(r=>({at:r.changed,here:r.scope===project||r.scope==='*',on:true,lesson:true,node:()=>card(r)}));
      const order = list => list.sort((a,b)=>b.here-a.here||b.at-a.at);
      const pick = (mine,teams) => order([...(kind==='team'?[]:own(mine)),...(kind==='mine'?[]:teams)]);
      const waiting = kind==='team'?[]:candidates;
      const using = pick(current,team.filter(e=>e.lesson&&e.on));
      const mine = kind==='team'?[]:current;
      const layer = { you:order(own(mine.filter(r=>r.scope==='*'))), here:order(own(mine.filter(r=>r.scope===project))),
        others:order(own(mine.filter(r=>r.scope!=='*'&&r.scope!==project))), team:pick([],team.filter(e=>e.lesson&&e.on)) };
      const off = pick(other,team.filter(e=>e.lesson&&!e.on));
      const notes = pick([],team.filter(e=>!e.lesson));
      const some = (list,n=8) => [...list.slice(0,n).map(x=>x.node()),
        list.length>n?h('details',{},h('summary',{},t('Xem thêm','More')+' · '+(list.length-n)),...list.slice(n).map(x=>x.node())):null];
      const fold = (title,list) => list.length?h('details',{},h('summary',{},title+' · '+list.length),...some(list,50)):null;
      const filter = h('select',{'aria-label':t('Loại kinh nghiệm','Kind of experience'),onchange:()=>{ kind=filter.value; drawXp(projects); xpBox.querySelector('select')?.focus(); }},
        ...[['all',t('Tất cả','All')],['mine',t('Từ chat của bạn','From your chats')],['team',t('Từ nhóm agent','From agent teams')]].map(([v,l])=>h('option',{value:v,selected:kind===v},l)));
      xpBox.replaceChildren(...[
        row(filter,kind!=='team'&&safe.length>1?button(t('Duyệt nhóm an toàn','Approve safe group')+' ('+safe.length+')',()=>decide(safe,'approve')):null),
        h('h4',{},t('Chờ bạn duyệt','Waiting for you')+' · '+waiting.length),
        ...(waiting.length?some(own(waiting),3):[hint(t('Không có đề xuất cần duyệt.','Nothing to review.'))]),
        // the four memories, each on its own: you, this project, this chat, what agent teams found out
        ...(kind==='team'?[]:[
          h('h4',{},t('Về bạn, dùng ở mọi dự án','About you, in every project')+' · '+layer.you.length),
          ...(layer.you.length?some(layer.you):[hint(t('Chưa có gì.','Nothing yet.'))]),
          project?h('h4',{},t('Của dự án này','This project')+' · '+layer.here.length):null,
          ...(project?layer.here.length?some(layer.here):[hint(t('Chưa có gì.','Nothing yet.'))]:[]),
          chat?h('h4',{},t('Của việc đang làm trong chat này','The task in this chat')):null,
          chat?taskBox:null]),
        fold(t('Của các dự án khác','Other projects'),layer.others),
        ...(kind==='mine'?[]:[h('h4',{},t('Kinh nghiệm nhóm agent rút ra','What agent teams found out')+' · '+layer.team.length),
          ...(layer.team.length?some(layer.team):[hint(t('Chưa có bài học nào đang bật.','No lessons are on yet.'))])]),
        fold(t('Đã tắt hoặc bỏ qua','Off or rejected'),off),
        fold(t('Ghi nhận của nhóm agent chưa thành bài học','Agent-team records without a lesson'),notes),
        kind!=='mine'&&projects.length?h('details',{},h('summary',{},t('Xoá kinh nghiệm nhóm agent theo dự án','Delete agent-team experience by project')),
          ...projects.map(p=>row(h('span',{},(p.project??t('Dự án không rõ','Unknown project'))+' · '+p.entries.length),
            button(t('Xoá tất cả','Delete all'),()=>remove(p.key,'*',t('Xoá mọi kinh nghiệm nhóm agent của dự án này?','Delete all agent-team experience for this project?')))))):null,
      ].filter(Boolean));
      xpTitle.textContent = t('Bộ nhớ','Memory')+' · '+(using.length+waiting.length);
    };
    // the limits you set in the open chat: told to every agent that takes it over
    const taskBox = h('div',{'aria-live':'polite'});
    const drawTask = list => taskBox.replaceChildren(...[list.length?h('ul',{},list.slice(0,12).map(x=>h('li',{},x))):hint(t('Bạn chưa đặt ràng buộc nào trong chat này.','You have set no limits in this chat.')),
      list.length>12?hint(t('và {} dòng nữa','and {} more lines',list.length-12)):null,
      row(button(t('Sửa ràng buộc','Edit limits'),()=>openLimits(chat.id,()=>load()))),
      hint(t('Lấy từ tin nhắn của bạn trong chat này. Chỉ dùng cho chat này, gửi cho agent khi đổi agent.','Taken from your messages in this chat. Used in this chat only, sent when another agent takes over.'))].filter(Boolean));
    const words = h('textarea',{rows:2,maxlength:300,'aria-label':t('Điều cần nhớ','Something to remember'),
      placeholder:t('Ví dụ: Dự án này dùng pnpm, không dùng npm','For example: This project uses pnpm, not npm'),oninput:()=>{draft=words.value;}});
    words.value = draft;
    const where = placePick(project??'*');
    const wrong = h('p',{class:'warn-ink',role:'alert'});
    const write = h('form',{class:'learn-write',onsubmit:async e=>{
      e.preventDefault();
      wrong.textContent='';
      const text=words.value.trim();
      if (!text) return words.focus();
      draft='';
      try { await load('remember',{text,scope:where.value}); } catch { draft=text; wrong.textContent=refused[0]; }
    }},h('label',{class:'field'},h('strong',{},t('Ghi điều agent cần nhớ','Write down something agents should remember')),words),
      row(where,h('button',{type:'submit',class:'btn small primary'},t('Ghi nhớ','Remember'))),wrong,
      hint(t('Gửi cho mọi tài khoản, kể cả khi chế độ học đang tắt. Không cấp thêm quyền cho agent.','Sent to every account, also when learning is off. It gives agents no extra permissions.')));
    const xpSection = h('section',{},xpTitle,write,
      hint(t('Bốn loại được giữ riêng: về bạn, của dự án, của chat và kinh nghiệm nhóm agent. Quy tắc của dự án này không dùng cho dự án khác.',
        'Four kinds are kept apart: about you, for a project, for a chat, and what agent teams found out. One project’s rules are never used in another.')),
      hint(t('Gồm lời dặn của bạn trong chat và bài học nhóm agent rút ra sau mỗi vòng sửa. Nhóm agent có dùng bài học hay không đặt ở Nâng cao → Nhóm agent.',
        'Your own instructions in chats, and lessons agent teams draw after a fix round. Whether a team applies them is set in Advanced → Agent team.')),
      xpBox);
    // fetched on open and on Refresh only; other re-renders (settings, decisions) reuse it
    if (path==='status' && !body) xpData = Promise.resolve().then(()=>api('team-experience')).then(r=>r?.projects??[]);
    if (chat && path==='status' && !body) limits = Promise.resolve().then(()=>api('chats/'+encodeURIComponent(chat.id)+'/handoff')).then(r=>r?.limits??[]);
    if (chat) limits.then(drawTask,()=>drawTask([]));
    xpData.then(drawXp,()=>{ drawXp([]); xpBox.append(hint(t('Không đọc được kinh nghiệm nhóm agent.','Could not load agent-team experience.'))); });
    const confirmForget = async () => await askYes(t('Xóa dữ liệu học liên quan? Lịch sử chat vẫn được giữ.','Forget related learning data? Chat history is kept.'));
    const confirmForgetAll = async () => await askYes(t('Xóa mọi dữ liệu học, gồm cả {} điều bạn tự ghi? Lịch sử chat vẫn được giữ.','Forget all learning data, including {} entries you wrote? Chat history is kept.',lessons.filter(r=>r.own).length));
    panel.replaceChildren(
      xpSection,
      section(t('Học từ những lượt chat mới','Learn from new turns'),
        row(mode,button(t('Lưu cài đặt','Save settings'),save,true),button(t('Làm mới','Refresh'),()=>load())),
        hint(t('Xử lý nền trên máy. ACM nhận diện lời dặn ngắn về ngôn ngữ, độ dài, định dạng và một số bước kiểm tra.',
          'Processed locally in the background. ACM detects short instructions about language, length, format and selected checks.')),
        hint(t('Ví dụ “Từ nay trả lời ngắn gọn”. Mặc định chỉ áp dụng trong thư mục hiện tại.',
          'Try “Always keep it short”. Preferences default to the current directory.')),
        h('strong',{},t('Tài khoản dùng chung kinh nghiệm','Profiles sharing lessons')),
        boxes.length?row(...boxes.map(b=>check(b.value,b))):hint(t('Chưa có tài khoản.','No profiles yet.')),
        check(t('Tổng kết lúc 08:00 thứ Hai theo giờ máy','Monday summary at 08:00 local time'),weekly),
        check(t('Thử sở thích an toàn lặp lại ở hai chat, tối đa 7 ngày','Try safe preferences repeated across two chats for up to 7 days'),trial),
        check(t('Đo bài học có ích không: mỗi chat bỏ ngẫu nhiên khoảng một nửa bài học được suy ra','Measure whether lessons help: each chat leaves out about half of the inferred lessons at random'),compare),
        hint(t('Lời bạn dặn thẳng và điều bạn tự ghi luôn được gửi, không bị bỏ ra.','What you said outright and what you wrote down is always sent, never left out.')),
        pendingTurns),
      section(t('Phân tích hội thoại bằng AI','AI conversation analysis'),
        check(t('Phân tích nền bằng agent của chat gốc','Analyze in the background with the original agent'),ai),
        check(t('Dùng tài khoản khác khi tài khoản gốc hết hạn mức','Use another account when the original is out of quota'),anyAgent),
        hint(t('Gửi câu có dấu hiệu cần ghi nhớ tới Codex hoặc Claude bằng tài khoản gốc. Dùng quota của bạn, tối đa {} lần gọi mỗi ngày. Bạn duyệt từng đề xuất trước khi áp dụng.',
          'Send likely preferences to Codex or Claude using the original account. Uses your quota, up to {} calls daily. Each suggestion needs approval.',data.dailyLimit)),
        hint(t('Khi bật, câu cần xét có thể được gửi tới tài khoản Codex hoặc Claude khác đang còn hạn mức trên máy này.',
          'When on, selected messages may be sent to another Codex or Claude account on this machine that still has quota.')),
        usage,s.ai?newTurns:null,
        data.aiStats?.failed?hint(t('Kiểm tra đăng nhập và hạn mức agent. Các quy tắc cục bộ vẫn hoạt động.',
          'Check agent sign-in and quota. Local rules still work.')):null),
      worthSection(data.compared??[],s,lessons),
      history(),
      section(t('Tổng kết tuần','Weekly review'),reports.length?report(reports[0]):hint(t('Chưa có tuần hoàn chỉnh có dữ liệu.','No completed weeks with data yet.')),
        reports.length>1?h('details',{},h('summary',{},t('Các tuần trước','Previous weeks')),...reports.slice(1).map(report)):null),
      section(t('Quyền riêng tư','Privacy'),
        chat?hint(chat.cwd+' · '+chat.id):null,
        row(chat?button(blockedChat?t('Cho học lại từ chat này','Resume this chat'):t('Quên và loại trừ chat','Forget and exclude chat'),async()=>{
          if (blockedChat||await confirmForget()) return load(blockedChat?'restore':'forget',{chat:chat.id});
        }):null,
        project?button(muted?t('Cho phép dự án','Include project'):t('Tạm ngưng dự án','Pause project'),
          ()=>load('settings',{mode:s.mode,profiles:s.profiles,epoch:s.epoch,trial:s.trial,reports:s.reports,
            muted:muted?s.muted.filter(p=>p!==project):[...s.muted,project]})):null,
        button(t('Quên tất cả và tắt','Forget all and disable'),async()=>await confirmForgetAll()&&load('forget',{all:true,epoch:s.epoch})))));
    const poll=async()=>{
      if (!live.isConnected || panel.closest('dialog')?.open===false) return;
      if (!document.hidden) {
        try {
          const state=await api('learning/status?progress=1');
          if (!live.isConnected) return;
          showProgress(state);
          feedback.textContent=state.history?.lessons!==data.history?.lessons?
            t('Danh sách bài học đã thay đổi. Bấm Làm mới để xem.','Lessons changed. Refresh to review.'):'';
        } catch {
          feedback.textContent=t('Chưa cập nhật được tiến độ. Đang thử lại…','Could not update progress. Retrying…');
        }
      }
      if (live.isConnected) setTimeout(poll,5000);
    };
    if (s.mode!=='off') setTimeout(poll,5000);
  };
  await load();
}
