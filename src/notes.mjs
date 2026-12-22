/*
 * Which of ACVX's own notes go with a message. A note costs tokens twice: when it is sent, and again
 * in every later turn that reads the conversation. So one is only added when it can matter here:
 *
 *   preview  the project has pages or screens, or the message asks for a picture
 *   plan     not for a one-line question, a translation or a rewrite
 *   the rest an agent that has them in its session is reminded of them in a line; it gets them whole
 *            again every few messages, and at once when its session was compacted. The checklist is
 *            not shortened that way: agents stop making one (measured 2026-12-20: 0 of 15 turns, not 7 of 16)
 *
 * What you allow an agent and the rules of the project are not notes: nothing here touches them.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Tokens of a text, roughly: no CLI says how many of a turn's tokens came from ACVX. Fitted on a real
 * measurement (2,100 characters of mostly Vietnamese notes were about 1,090 tokens).
 */
export function estimateTokens(text) {
  let plain = 0;
  let other = 0;
  for (const c of String(text ?? '')) if (c.charCodeAt(0) < 128) plain += 1; else other += 1;
  return Math.round(plain / 4 + other * 1.1);
}

const SCREEN_FILE = /\.(html?|css|scss|sass|less|[jt]sx|vue|svelte|astro|dart|xaml|razor|cshtml|storyboard|xib|qml|kv|ui|blade\.php|ejs|hbs|pug|twig|erb|mdx)$/i;
const SKIP = /^(\.|node_modules$|vendor$|venv$|dist$|build$|out$|target$|bin$|obj$|coverage$|__pycache__$)/;
const LOOK_MAX = 1500; // names read at most
const LOOK_DEPTH = 5;
const KEEP_MS = 10 * 60_000;
const looked = new Map(); // folder -> { at, has }

/** Whether the project has pages or screens. A folder too big to read through counts as one that has. */
export function hasScreens(cwd, now = Date.now()) {
  const old = looked.get(cwd);
  if (old && now - old.at < KEEP_MS) return old.has;
  let left = LOOK_MAX;
  let has = false;
  let level = [cwd];
  for (let depth = 0; depth < LOOK_DEPTH && level.length && !has; depth += 1) {
    const below = [];
    for (const dir of level) {
      let list;
      try { list = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      left -= list.length;
      if (left < 0 || list.some((e) => e.isFile() && SCREEN_FILE.test(e.name))) { has = true; break; }
      for (const e of list) if (e.isDirectory() && !SKIP.test(e.name)) below.push(join(dir, e.name));
    }
    level = below;
  }
  looked.set(cwd, { at: now, has });
  if (looked.size > 200) looked.delete(looked.keys().next().value);
  return has;
}

// a picture, a screen or how something looks, in the languages of the page
const PICTURE = /\b(ui|ux|css|html|layout|screens?|screenshots?|images?|pictures?|photos?|videos?|gifs?|icons?|logos?|charts?|graphs?|diagrams?|design|preview|theme|colou?rs?|buttons?|page|animation|bildschirm|bild(er)?|oberfläche|écran|capture|imagen|pantalla|diseño|imagem|tela)\b|giao diện|màn hình|hình|ảnh|biểu đồ|sơ đồ|thiết kế|xem trước|màu|nút|trang|bố cục|界面|屏幕|图片|图像|截图|视频|图表|设计|画面|画像|動画|デザイン|スクリーン|화면|이미지|사진|영상|디자인|หน้าจอ|ภาพ|รูป|วิดีโอ|ออกแบบ/iu;
export const wantsPicture = (text) => PICTURE.test(String(text ?? ''));

const REWRITE = /^(dịch|viết lại|rút gọn|tóm tắt|giải thích|translate|rewrite|summarize|explain)\b[^\n]*$/iu;
/** A one-line question or a small job on words: no list of steps comes from it. */
export function quickAsk(text) {
  const s = String(text ?? '').trim();
  return Boolean(s) && s.length <= 160 && !/[\r\n]/.test(s) && (/[?？]$/.test(s) || REWRITE.test(s));
}

const list = (texts) => texts.map((t, i) => `(${i + 1}) ${t}`).join(' ');
/**
 * What you wrote down yourself (learning/client.mjs ownMemory), told in one line. `was`: the agent's session
 * holds an earlier list, which this one replaces; also when nothing is left of it.
 */
export function memoryNote(own, was = false) {
  if (!own) return was ? '\n\n[acm] Bộ nhớ người dùng tự ghi: nay không còn điều nào. Bỏ qua danh sách đã gửi trước đó.' : '';
  return `\n\n[acm] Bộ nhớ người dùng tự ghi${was ? ', vừa đổi nên thay cho danh sách đã gửi trước đó' : ''}. Tin nhắn hiện tại và quy tắc trong dự án được ưu tiên hơn; không cấp thêm quyền.`
    + (own.user.length ? ` Cho mọi dự án: ${list(own.user)}` : '')
    + (own.project.length ? ` Riêng dự án này${own.user.length ? ', ưu tiên hơn phần trên' : ''}: ${list(own.project)}` : '');
}

/** Messages an agent answers from what its session was told before; then it is told whole again. */
export const TOLD_FOR = 6;

/**
 * { preview, plan, short, told }: which notes to send, and what to remember of this session.
 * `last`: what was remembered ({ key, n }); `key`: the settings the notes depend on.
 */
export function chooseNotes({ text, cwd = null, last = null, key = '', attachments = 0 }) {
  const picture = wantsPicture(text) || (cwd ? hasScreens(cwd) : true);
  const plan = attachments > 0 || !quickAsk(text);
  // told before means: with the notes this message needs
  const fits = last && last.key === key && last.n < TOLD_FOR && (!picture || last.preview) && (!plan || last.plan);
  if (fits) return { preview: picture, plan, short: true, told: { ...last, n: last.n + 1 } };
  return { preview: picture, plan, short: false, told: { key, n: 1, preview: picture, plan } };
}

/** The line that stands for the notes an agent has already; the checklist's own note goes beside it. */
export function shortNote({ ask, next, preview }) {
  const parts = [
    ask ? 'acm-ask when the user must decide' : '',
    preview ? 'a real preview of visual changes' : '',
    next ? 'acm-next at the end' : '',
  ].filter(Boolean);
  return parts.length ? `\n\n[acm] As told before: ${parts.join('; ')}.` : '';
}
