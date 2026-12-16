export async function learningSettings(panel, { h, api, guard, chat, vi }) {
  const t = (a,b) => vi ? a : b;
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
    const save = () => {
      const allowed = boxes.filter(b=>b.checked).map(b=>b.value);
      if (mode.value!=='off' && !allowed.length) throw Error(t('Hãy chọn tài khoản được phép học.','Select a profile first.'));
      return load('settings',{mode:mode.value,profiles:allowed,epoch:s.epoch,ai:ai.checked,agentConsent:ai.checked,trial:trial.checked,reports:weekly.checked,muted:s.muted});
    };
    const states = { active:t('Đang áp dụng','Active'),candidate:t('Đề xuất','Proposed'),later:t('Đã hoãn','Deferred'),
      trial:t('Đang thử','Trial'),rejected:t('Đã bỏ qua','Rejected'),suspended:t('Đã tạm ngưng','Suspended') };
    const decide = (rows,action) => load('decisions',{requestId:crypto.randomUUID(),items:rows.map(({id,version})=>({id,version,action}))});
    const card = r => {
      const active = ['active','trial'].includes(r.state);
      return h('article',{},r.kind?hint(t('AI · Khi nhắc đến “','AI · Trigger “')+r.trigger+'”'):null,
        h('strong',{},vi?r.text:r.english),
        hint([states[r.state],r.scope==='*'?t('Mọi dự án','All projects'):r.scope,r.signals+' '+t('tín hiệu','signals')].join(' · ')),
        row(active?button(t('Tạm ngưng','Pause'),()=>decide([r],'suspend')):
          button(t('Duyệt','Approve'),()=>decide([r],'approve')),
          r.state==='candidate'?button(t('Hoãn 7 ngày','Defer 7 days'),()=>decide([r],'later')):null,
          r.state!=='rejected'?button(t('Bỏ qua','Reject'),()=>decide([r],'reject')):null),
        h('details',{},h('summary',{},t('Nguồn và lịch sử','Sources and history')),
          hint('Chat · '+r.sources.join(', ')),...audit.filter(a=>a.lesson===r.id).map(a=>hint(
            new Date(a.at).toLocaleString()+' · v'+a.version+' · '+states[a.action]))));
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
        return lesson?hint(topic.chats+' chat · '+(vi?lesson.text:lesson.english)):null;
      }),
      ...(r.changes??[]).map(change=>{
        const lesson=lessons.find(l=>l.id===change.lesson);
        return lesson?hint(states[change.action]+' · '+(vi?lesson.text:lesson.english)):null;
      }),
      hint(t('Lượt có gợi ý chưa chứng minh chất lượng đã tăng.','Prompt hints alone do not establish improvement.')));
    const project = chat?.cwd && (/^[a-z]:/i.test(chat.cwd)?chat.cwd.toLowerCase():chat.cwd);
    const muted = s.muted.includes(project);
    const blockedChat = blocked.includes(chat?.id);
    const history = () => {
      const stats=data.history;
      const enabled=s.ai && s.mode!=='off' && s.profiles.length>0;
      const source=h('select',{'aria-label':t('Kho hội thoại','Chat source')},
        data.hasMainHistory?h('option',{value:'main'},t('ACM chính','Main ACM')):null,
        h('option',{value:'local'},data.hasMainHistory?t('Bản thử','Pilot'):t('Máy này','This device')));
      const days=h('select',{'aria-label':t('Thời gian','Range')},...[7,30,90,0].map(n=>
        h('option',{value:n,selected:n===30},n?n+t(' ngày qua',' days'):t('Tất cả thời gian','All time'))));
      const preview=h('div',{class:'history-preview','aria-live':'polite'});
      const control=action=>load('controlHistory',{action,epoch:s.epoch});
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
            check([new Date(r.latest).toLocaleDateString(),r.scope,r.profiles.join(', '),r.key.split(':')[1],r.count+t(' lượt',' turns')].join(' · '),r.box)));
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
        stats?.total?row(h('strong',{},stats.done+' / '+stats.total+t(' lượt đã phân tích',' analyzed')),
          hint(stats.pending+t(' chờ · ',' pending · ')+stats.skipped+t(' bỏ qua · ',' skipped · ')+stats.failed+t(' lỗi · ',' failed · ')+stats.lessons+t(' bài học',' lessons'))):null,
        stats?.total?row(stats.pending&&enabled?button(s.historyPaused?t('Tiếp tục','Resume'):t('Tạm dừng','Pause'),
          ()=>control(s.historyPaused?'resume':'pause')):null,
          stats.failed&&enabled?button(t('Thử lại lượt lỗi','Retry failed'),()=>control('retry')):null,
          button(t('Cập nhật tiến độ','Refresh progress'),()=>load()),
          button(t('Quên phần đã nhập','Forget imported history'),()=>window.confirm(t('Xóa hàng đợi và bài học chỉ dựa trên lịch sử đã nhập? Chat gốc vẫn được giữ.',
            'Remove the queue and lessons relying only on imported history? Original chats will be kept.'))&&control('clear'))):null);
    };
    const confirmForget = () => window.confirm(t('Xóa dữ liệu học liên quan? Lịch sử chat vẫn được giữ.','Forget related learning data? Chat history is kept.'));
    panel.replaceChildren(
      section(t('Học từ những lượt chat mới','Learn from new turns'),
        row(mode,button(t('Lưu cài đặt','Save settings'),save,true),button(t('Làm mới','Refresh'),()=>load())),
        hint(t('Xử lý trên máy khi rảnh. ACM nhận diện lời dặn ngắn về ngôn ngữ, độ dài, định dạng và một số bước kiểm tra.',
          'Processed locally when idle. ACM detects short instructions about language, length, format and selected checks.')),
        hint(t('Ví dụ “Từ nay trả lời ngắn gọn”. Mặc định chỉ áp dụng trong thư mục hiện tại.',
          'Try “Always keep it short”. Preferences default to the current directory.')),
        h('strong',{},t('Tài khoản dùng chung kinh nghiệm','Profiles sharing lessons')),
        boxes.length?row(...boxes.map(b=>check(b.value,b))):hint(t('Chưa có tài khoản.','No profiles yet.')),
        check(t('Tổng kết lúc 08:00 thứ Hai theo giờ máy','Monday summary at 08:00 local time'),weekly),
        check(t('Thử sở thích an toàn lặp lại ở hai chat, tối đa 7 ngày','Try safe preferences repeated across two chats for up to 7 days'),trial),
        hint(t('Đang chờ xử lý · ','Pending · ')+data.pending+'   /   '+t('Lỗi đọc · ','Read failures · ')+(s.failed??0))),
      section(t('Phân tích hội thoại bằng AI','AI conversation analysis'),
        check(t('Dùng agent của chat gốc khi rảnh','Use the original chat agent when idle'),ai),
        hint(t(`Gửi câu có dấu hiệu cần ghi nhớ tới Codex hoặc Claude bằng tài khoản gốc. Dùng quota của bạn, tối đa ${data.dailyLimit} lần gọi mỗi ngày. Bạn duyệt từng đề xuất trước khi áp dụng.`,
          `Send likely preferences to Codex or Claude using the original account. Uses your quota, up to ${data.dailyLimit} calls daily. Each suggestion needs approval.`)),
        data.budget?hint(t('Hôm nay · ','Today · ')+data.budget.calls+'/'+data.dailyLimit+' '+t('lượt gọi · ','calls · ')+
          data.budget.input+' '+t('token vào · ','input tokens · ')+data.budget.output+' '+t('token ra đã ghi nhận','output tokens recorded')):null,
        s.historyPaused && data.history?.pending?hint(t('Lịch sử đang tạm dừng. Bật agent và lưu, sau đó chọn Tiếp tục để phân tích các lượt cũ qua tài khoản gốc.',
          'History is paused. Enable the agent, save and resume to process old messages using the original account.')):null,
        s.ai?hint(t('7 ngày qua · ','Last 7 days · ')+(data.aiStats?.done??0)+t(' đã phân tích · ',' analyzed · ')+
          (data.aiStats?.pending??0)+t(' đang chờ · ',' pending · ')+(data.aiStats?.failed??0)+t(' lỗi',' failed')):null,
        data.aiStats?.failed?hint(t('Kiểm tra đăng nhập và hạn mức agent. Các quy tắc cục bộ vẫn hoạt động.',
          'Check agent sign-in and quota. Local rules still work.')):null),
      history(),
      section(t('Tổng kết tuần','Weekly review'),reports.length?report(reports[0]):hint(t('Chưa có tuần hoàn chỉnh có dữ liệu.','No completed weeks with data yet.')),
        reports.length>1?h('details',{},h('summary',{},t('Các tuần trước','Previous weeks')),...reports.slice(1).map(report)):null),
      section(t('Đề xuất','Recommendations')+' · '+candidates.length,
        safe.length>1?row(button(t('Duyệt nhóm an toàn','Approve safe group')+' ('+safe.length+')',()=>decide(safe,'approve'))):null,
        ...candidates.slice(0,3).map(card),
        candidates.length>3?h('details',{},h('summary',{},t('Xem thêm','More')),...candidates.slice(3).map(card)):null,
        !candidates.length?hint(t('Không có đề xuất cần duyệt.','Nothing to review.')):null),
      section(t('Bài học đã chọn','Selected lessons')+' · '+current.length,...current.map(card),
        other.length?h('details',{},h('summary',{},t('Lịch sử','History')+' · '+other.length),...other.map(card)):null),
      section(t('Quyền riêng tư','Privacy'),
        chat?hint(chat.cwd+' · '+chat.id):null,
        row(chat?button(blockedChat?t('Cho học lại từ chat này','Resume this chat'):t('Quên và loại trừ chat','Forget and exclude chat'),()=>{
          if (blockedChat||confirmForget()) return load(blockedChat?'restore':'forget',{chat:chat.id});
        }):null,
        project?button(muted?t('Cho phép dự án','Include project'):t('Tạm ngưng dự án','Pause project'),
          ()=>load('settings',{mode:s.mode,profiles:s.profiles,epoch:s.epoch,trial:s.trial,reports:s.reports,
            muted:muted?s.muted.filter(p=>p!==project):[...s.muted,project]})):null,
        button(t('Quên tất cả và tắt','Forget all and disable'),()=>confirmForget()&&load('forget',{all:true,epoch:s.epoch})))));
  };
  await load();
}
