import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {writeFileSync,renameSync} from 'node:fs';
import {historicalEntries} from './src/learning/history.mjs';
import {loadConfig} from './src/config.mjs';
import {conversation} from './src/learning/ai.mjs';

const cfg={hub:join(homedir(),'.acm-learning-pilot/shared'),historyHub:loadConfig().hub};
const report=join(process.cwd(),'learning-quality.md');
const reviews=new Map([
  [1,'Bỏ qua. Yêu cầu trả lời một từ chỉ có giá trị trong lượt đó.'],
  [2,'Bỏ qua. AI đảo ngược ý đã nhận phản hồi thành chưa có phản hồi.'],
  [3,'Bỏ qua. AI suy diễn kích thước tệp và bỏ sót yêu cầu chỉ lấy đầu mục lớn.'],
  [4,'Bỏ qua. Yêu cầu thay đổi quyền cho một lần chạy chưa chứng minh mọi lần tạo Excel đều cần quyền cài đặt dự án.'],
]);
const norm=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d');
const words=s=>new Set(norm(s).match(/\b[a-z0-9]{2,}\b/g)??[]);
const overlap=(a,b)=>[...a].filter(w=>b.has(w)).length/Math.max(1,a.size);
const started=Date.now();
let previous='', lastProgress=started, failures=0;
function tick(){
 const db=new DatabaseSync(join(cfg.hub,'learning-v1','memory.sqlite'),{readOnly:true});
 let rows,stats;
 try{
   db.exec('PRAGMA busy_timeout=2000; BEGIN');
   stats=db.prepare("select count(*) total,min(e.at) start,sum(a.state='done') done,sum(a.state='pending') pending,sum(a.state='failed') failed,sum(a.state='skipped') skipped,count(a.lease) busy from ai_turns a join history_refs h on h.event=a.event join events e on e.id=a.event").get();
   rows=db.prepare("select l.id,l.state,a.trigger,a.content,h.source,h.hash,t.offset,t.bytes,e.chat,e.scope from lessons l join ai_details a on a.lesson=l.id join evidence v on v.lesson=l.id join history_refs h on h.event=v.event join ai_turns t on t.event=h.event join events e on e.id=h.event order by l.id").all();
 }finally{db.close()}
 const {total,done,pending,failed,skipped,busy}=stats;
 if(!total)return false;
 const stamp=JSON.stringify([pending,done,failed,skipped]);
 if(previous!==stamp){lastProgress=Date.now();previous=stamp}
 const lessons=new Map();
 for(const r of rows){
   const entry=lessons.get(r.id)??{...r,sourceWords:new Set(),chats:new Set(),temporary:false,missing:false};
   try{
     const text=conversation([historicalEntries(cfg,r)]).find(p=>p.role==='user')?.text??'';
     if(!text)entry.missing=true;
     for(const w of words(text))entry.sourceWords.add(w);
     entry.temporary ||= /chi tra loi|lan nay|bi ngat|lam tiep|hom nay|thu lai|chay lai|kiem tra giup/.test(norm(text));
   }catch{entry.missing=true}
   entry.chats.add(r.chat);lessons.set(r.id,entry);
 }
 const now=new Date();
 const elapsed=(now-stats.start)/60000;
 const pace=elapsed>0?(total-pending)/elapsed:0;
 const lines=['# ACM · Theo dõi học lịch sử','',now.toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})+' (giờ Việt Nam)','',
 pending===0?'**Đã hết hàng đợi.**':Date.now()-lastProgress>300000?'**Chưa có tiến triển trong 5 phút. Kiểm tra pilot, Ollama hoặc trạng thái tạm dừng.**':'**Đang theo dõi.**',
 '',[done+'/'+total+' đã phân tích',pending+' chờ (gồm '+busy+' đang chạy)',failed+' lỗi',skipped+' bỏ qua',lessons.size+' bài học'].join(' · '),'',
 pending&&pace?'Còn khoảng '+Math.round(pending/pace)+' phút nếu giữ tốc độ trung bình từ lúc nhập.':'',
 '','## Đối chiếu thủ công','',...[...reviews].filter(([id])=>lessons.has(id)).map(([id,msg])=>'- Bài '+id+' · '+msg),
 '','## Sàng lọc tự động','',
 'Cảnh báo chỉ dùng để chọn bài cần đọc lại. Ít từ trùng có thể do diễn đạt khác. Nguồn chỉ gồm lời người dùng ở lượt tương ứng. Không có cảnh báo cũng chưa chứng minh bài đúng.','',
 '| Bài | Trạng thái | Chat nguồn | Cảnh báo |','|---|---|---:|---|'];
 const seen=[];let flagged=0;
 for(const r of lessons.values()){
   const warnings=[],w=words(r.content);
   if(r.missing)warnings.push('Thiếu nguồn');
   if(r.temporary)warnings.push('Có dấu hiệu yêu cầu một lần');
   if(/quyen|permission|allowlist|xac thuc/.test(norm(r.content)))warnings.push('Liên quan quyền, cần kiểm chứng');
   if(norm(r.trigger).trim().split(/\s+/).length<2)warnings.push('Từ khóa đơn');
   if(!r.missing&&overlap(w,r.sourceWords)<0.35)warnings.push('Ít từ trùng nguồn');
   const similar=seen.find(o=>overlap(w,o.w)>=0.8&&overlap(o.w,w)>=0.8);
   if(similar)warnings.push('Gần bài '+similar.id);
   seen.push({id:r.id,w});
   if(warnings.length)flagged++;
   lines.push('| '+r.id+' | '+r.state+' | '+r.chats.size+' | '+(warnings.join(', ')||'—')+' |');
 }
 lines.push('','Có '+flagged+'/'+lessons.size+' bài cần chú ý theo bộ lọc tự động. Không tự duyệt hoặc sửa bài.','');
 writeFileSync(report+'.tmp',lines.join('\n'));renameSync(report+'.tmp',report);
 return pending>0;
}
function poll(){
 let more=true;
 try{more=tick();failures=0}catch{failures++}
 if(more&&failures<10&&Date.now()-started<24*3600000)setTimeout(poll,30000);
}
poll();
