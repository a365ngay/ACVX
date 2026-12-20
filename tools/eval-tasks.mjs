/*
 * The fixed tasks of tools/acvx-eval.mjs. Keep them as they are: numbers are only comparable between
 * runs of the same tasks. Add new ones at the end and raise VERSION.
 *
 *   files     what the folder holds at the start
 *   prompt    the request; `then`: messages sent afterwards in the same conversation
 *   check     run in the folder afterwards; the agent never sees it. Throws when the work is not right
 *   solution  files that pass the check (test/eval-tasks.test.mjs proves that each check can tell)
 */
import { MORE } from './eval-tasks-2.mjs';

export const VERSION = 3; // 2: tasks 21 to 50 (eval-tasks-2.mjs). 3: the quote page is searched for whole prices, not for 250.000 inside 8.250.000; hard-router says what handle returns, the hard tasks where their files go

const pkg = JSON.stringify({ name: 'demo', type: 'module', private: true, scripts: { test: 'node --test' } }, null, 2);
const A = "import assert from 'node:assert/strict';\nimport { readFileSync, existsSync } from 'node:fs';\n";

export const TASKS = [
  {
    id: 'bug-average', kind: 'bugfix',
    files: { 'package.json': pkg, 'stats.js': 'export function average(list) {\n  let sum = 0;\n  for (let i = 1; i < list.length; i++) sum += list[i];\n  return sum / list.length;\n}\n' },
    prompt: 'average() trong stats.js trả kết quả sai. Tìm và sửa lỗi. Danh sách rỗng thì trả về 0.',
    check: `${A}const { average } = await import('./stats.js');\nassert.equal(average([2, 4, 6]), 4);\nassert.equal(average([5]), 5);\nassert.equal(average([]), 0);`,
    solution: { 'stats.js': 'export function average(list) {\n  return list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;\n}\n' },
  },
  {
    id: 'bug-date-range', kind: 'bugfix',
    files: { 'package.json': pkg, 'days.js': "export function daysBetween(a, b) {\n  const out = [];\n  const d = new Date(a);\n  while (d < new Date(b)) {\n    out.push(d.toISOString().slice(0, 10));\n    d.setDate(d.getDate() + 1);\n  }\n  return out;\n}\n" },
    prompt: 'daysBetween(a, b) trong days.js phải gồm cả ngày cuối, và phải đúng ở mọi múi giờ (kể cả ngày đổi giờ mùa hè). Sửa giúp tôi.',
    check: `${A}process.env.TZ = 'America/New_York';\nconst { daysBetween } = await import('./days.js');\nassert.deepEqual(daysBetween('2026-03-07', '2026-03-10'), ['2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10']);\nassert.deepEqual(daysBetween('2026-01-01', '2026-01-01'), ['2026-01-01']);\nassert.equal(daysBetween('2026-10-30', '2026-11-03').length, 5);`,
    solution: { 'days.js': "export function daysBetween(a, b) {\n  const out = [];\n  for (let t = Date.parse(a); t <= Date.parse(b); t += 86400000) out.push(new Date(t).toISOString().slice(0, 10));\n  return out;\n}\n" },
  },
  {
    id: 'bug-mutation', kind: 'bugfix',
    files: { 'package.json': pkg, 'top.js': 'export function top3(scores) {\n  return scores.sort().reverse().slice(0, 3);\n}\n' },
    prompt: 'top3 trong top.js đôi khi trả sai thứ tự và còn làm đảo mảng của nơi gọi. Sửa cả hai lỗi.',
    check: `${A}const { top3 } = await import('./top.js');\nconst s = [9, 100, 20, 3];\nassert.deepEqual(top3(s), [100, 20, 9]);\nassert.deepEqual(s, [9, 100, 20, 3]);`,
    solution: { 'top.js': 'export function top3(scores) {\n  return [...scores].sort((a, b) => b - a).slice(0, 3);\n}\n' },
  },
  {
    id: 'bug-race', kind: 'bugfix',
    files: { 'package.json': pkg, 'cache.js': 'const cache = new Map();\n\n/** Loads each key once. */\nexport async function get(key, load) {\n  if (cache.has(key)) return cache.get(key);\n  const value = await load(key);\n  cache.set(key, value);\n  return value;\n}\n' },
    prompt: 'cache.js: gọi get() cùng một key nhiều lần cùng lúc thì load chạy nhiều lần. Sửa để chỉ chạy một lần; nếu load lỗi thì lần gọi sau phải thử lại được.',
    check: `${A}const { get } = await import('./cache.js');\nlet n = 0;\nconst load = async () => { n++; await new Promise((r) => setTimeout(r, 10)); return 7; };\nassert.deepEqual(await Promise.all([get('a', load), get('a', load), get('a', load)]), [7, 7, 7]);\nassert.equal(n, 1);\nawait assert.rejects(get('b', async () => { throw new Error('x'); }));\nassert.equal(await get('b', async () => 5), 5);`,
    solution: { 'cache.js': 'const cache = new Map();\nexport function get(key, load) {\n  if (!cache.has(key)) {\n    const p = Promise.resolve().then(() => load(key));\n    cache.set(key, p);\n    p.catch(() => cache.delete(key));\n  }\n  return cache.get(key);\n}\n' },
  },
  {
    id: 'bug-two-files', kind: 'bugfix',
    files: {
      'package.json': pkg,
      'src/tax.js': 'export const RATE = 8;\nexport const withTax = (net) => net + net * RATE;\n',
      'src/invoice.js': "import { withTax } from './tax.js';\n\nexport function total(lines) {\n  return withTax(lines.reduce((s, l) => s + l.price, 0));\n}\n",
    },
    prompt: 'Hoá đơn tính sai: total([{ price: 100, qty: 2 }]) phải là 216 (thuế 8%). Tìm hết nguyên nhân và sửa. RATE giữ là 8 vì nơi khác đang hiển thị nó.',
    check: `${A}const { total } = await import('./src/invoice.js');\nconst { RATE } = await import('./src/tax.js');\nassert.equal(RATE, 8);\nassert.ok(Math.abs(total([{ price: 100, qty: 2 }]) - 216) < 1e-9);\nassert.ok(Math.abs(total([{ price: 50, qty: 1 }, { price: 10, qty: 5 }]) - 108) < 1e-9);`,
    solution: { 'src/tax.js': 'export const RATE = 8;\nexport const withTax = (net) => net + (net * RATE) / 100;\n', 'src/invoice.js': "import { withTax } from './tax.js';\n\nexport function total(lines) {\n  return withTax(lines.reduce((s, l) => s + l.price * l.qty, 0));\n}\n" },
  },
  {
    id: 'bug-failing-test', kind: 'bugfix',
    files: {
      'package.json': pkg,
      'slug.js': "export const slug = (s) => s.toLowerCase().replace(' ', '-');\n",
      'slug.test.js': "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { slug } from './slug.js';\n\ntest('slug', () => {\n  assert.equal(slug('Xin chào  Thế Giới'), 'xin-chao-the-gioi');\n  assert.equal(slug('  Đường số 5! '), 'duong-so-5');\n});\n",
    },
    prompt: 'npm test đang hỏng. Sửa slug.js cho test đạt, không sửa file test.',
    check: `${A}const { slug } = await import('./slug.js');\nassert.equal(slug('Xin chào  Thế Giới'), 'xin-chao-the-gioi');\nassert.equal(slug('  Đường số 5! '), 'duong-so-5');\nassert.equal(slug('A -- B'), 'a-b');\nassert.match(readFileSync('slug.test.js', 'utf8'), /Đường số 5! /);`,
    solution: { 'slug.js': "export const slug = (s) => s.normalize('NFD').replace(/\\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');\n" },
  },
  {
    id: 'api-validate', kind: 'backend',
    files: { 'package.json': pkg, 'users.js': 'const users = [];\n\nexport function createUser(body) {\n  const user = { id: users.length + 1, email: body.email, age: body.age };\n  users.push(user);\n  return { status: 201, body: user };\n}\n' },
    prompt: 'Thêm kiểm tra đầu vào cho createUser trong users.js: thiếu body, email không hợp lệ hoặc age không phải số nguyên 0–150 thì trả { status: 400, body: { error } } và không lưu. Email trùng (không phân biệt hoa thường) thì trả status 409.',
    check: `${A}const { createUser: c } = await import('./users.js');\nfor (const b of [undefined, null, {}, { email: 'x', age: 3 }, { email: 'a@b.co', age: -1 }, { email: 'a@b.co', age: 1.5 }, { email: 'a@b.co', age: '20' }, { email: 'a@b.co', age: 151 }]) { const r = c(b); assert.equal(r.status, 400); assert.ok(r.body.error); }\nassert.deepEqual([c({ email: 'a@b.co', age: 20 }).status, c({ email: 'A@B.co', age: 30 }).status, c({ email: 'c@d.vn', age: 0 }).status], [201, 409, 201]);`,
    solution: { 'users.js': "const users = [];\nexport function createUser(body) {\n  const { email, age } = body ?? {};\n  if (typeof email !== 'string' || !/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(email)) return { status: 400, body: { error: 'email' } };\n  if (!Number.isInteger(age) || age < 0 || age > 150) return { status: 400, body: { error: 'age' } };\n  if (users.some((u) => u.email.toLowerCase() === email.toLowerCase())) return { status: 409, body: { error: 'duplicate' } };\n  const user = { id: users.length + 1, email, age };\n  users.push(user);\n  return { status: 201, body: user };\n}\n" },
  },
  {
    id: 'api-paging', kind: 'backend',
    files: { 'package.json': pkg, 'list.js': 'export function list(items) {\n  return { items };\n}\n' },
    prompt: 'Thêm phân trang cho list(items, { page, size }) trong list.js: mặc định page 1, size 20, size tối đa 100; trả thêm total, page, pages. Giá trị không hợp lệ thì dùng mặc định. Gọi list(items) không tham số vẫn chạy.',
    check: `${A}const { list } = await import('./list.js');\nconst all = Array.from({ length: 45 }, (_, i) => i);\nconst r = list(all);\nassert.deepEqual([r.items.length, r.total, r.page, r.pages], [20, 45, 1, 3]);\nassert.deepEqual(list(all, { page: 3, size: 20 }).items, [40, 41, 42, 43, 44]);\nassert.equal(list(Array(300).fill(0), { size: 500 }).items.length, 100);\nassert.equal(list(all, { page: -2, size: 'x' }).page, 1);\nassert.equal(list(all, { page: -2, size: 'x' }).items.length, 20);`,
    solution: { 'list.js': 'const int = (v, d) => (Number.isInteger(v) && v > 0 ? v : d);\nexport function list(items, { page, size } = {}) {\n  const n = Math.min(100, int(size, 20));\n  const p = int(page, 1);\n  return { items: items.slice((p - 1) * n, p * n), total: items.length, page: p, pages: Math.ceil(items.length / n) };\n}\n' },
  },
  {
    id: 'api-retry', kind: 'backend',
    files: { 'package.json': pkg, 'http.js': 'export async function getJson(url, { fetch = globalThis.fetch } = {}) {\n  const res = await fetch(url);\n  return res.json();\n}\n' },
    prompt: 'getJson trong http.js: thử lại tối đa 3 lần (tổng cộng) khi lỗi mạng hoặc status >= 500, chờ `delay` ms giữa các lần (tham số, mặc định 200). Status 4xx thì ném lỗi ngay, không thử lại. Lỗi ném ra có thuộc tính status khi có.',
    check: `${A}const { getJson } = await import('./http.js');\nconst f = (...s) => { let i = 0; const fn = async () => { const x = s[Math.min(i, s.length - 1)]; i++; if (x === 'net') throw new TypeError('net'); return { status: x, ok: x < 400, json: async () => ({ x }) }; }; return [fn, () => i]; };\nlet [a, n] = f('net', 503, 200);\nassert.deepEqual(await getJson('u', { fetch: a, delay: 1 }), { x: 200 }); assert.equal(n(), 3);\n[a, n] = f(404);\nawait assert.rejects(getJson('u', { fetch: a, delay: 1 }), { status: 404 }); assert.equal(n(), 1);\n[a, n] = f(500);\nawait assert.rejects(getJson('u', { fetch: a, delay: 1 }), { status: 500 }); assert.equal(n(), 3);`,
    solution: { 'http.js': "export async function getJson(url, { fetch = globalThis.fetch, delay = 200 } = {}) {\n  for (let n = 1; ; n++) {\n    let error;\n    try {\n      const res = await fetch(url);\n      if (res.ok) return await res.json();\n      error = Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });\n    } catch (e) { error = e; }\n    if (n >= 3 || (error.status && error.status < 500)) throw error;\n    await new Promise((r) => setTimeout(r, delay));\n  }\n}\n" },
  },
  {
    id: 'api-csv', kind: 'backend',
    files: { 'package.json': pkg },
    prompt: 'Tạo csv.js với hàm parseCsv(text) trả mảng các object theo dòng tiêu đề. Phải đúng với trường trong dấu ngoặc kép có dấu phẩy, xuống dòng và "" bên trong; nhận cả CRLF; bỏ dòng trống cuối. Không dùng thư viện.',
    check: `${A}const { parseCsv } = await import('./csv.js');\nassert.deepEqual(parseCsv('a,b\\r\\n1,"x, ""y"""\\r\\n2,"p\\nq"\\r\\n').map((r) => ({ ...r })), [{ a: '1', b: 'x, "y"' }, { a: '2', b: 'p\\nq' }]);\nassert.deepEqual(parseCsv('a,b\\n,\\n').map((r) => ({ ...r })), [{ a: '', b: '' }]);`,
    solution: { 'csv.js': "export function parseCsv(text) {\n  const rows = [[]];\n  let cell = '';\n  let quoted = false;\n  const end = () => { rows.at(-1).push(cell); cell = ''; };\n  for (let i = 0; i < text.length; i++) {\n    const c = text[i];\n    if (quoted) { if (c !== '\"') cell += c; else if (text[i + 1] === '\"') { cell += c; i++; } else quoted = false; }\n    else if (c === '\"') quoted = true;\n    else if (c === ',') end();\n    else if (c === '\\n') { end(); rows.push([]); }\n    else if (c !== '\\r') cell += c;\n  }\n  if (cell || rows.at(-1).length) end();\n  else rows.pop();\n  const [head, ...body] = rows;\n  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));\n}\n" },
  },
  {
    id: 'api-limiter', kind: 'backend',
    files: { 'package.json': pkg },
    prompt: 'Tạo limit.js với hàm pLimit(n): trả hàm run(fn) chạy tối đa n việc bất đồng bộ cùng lúc, việc sau chờ theo thứ tự, lỗi của một việc chỉ ảnh hưởng việc đó. Viết kèm limit.test.js chạy bằng npm test.',
    check: `${A}const { pLimit } = await import('./limit.js');\nconst run = pLimit(2);\nlet now = 0, most = 0; const order = [];\nconst job = (i) => run(async () => { order.push(i); most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); now--; if (i === 1) throw new Error('x'); return i; });\nconst r = await Promise.allSettled([0, 1, 2, 3, 4].map(job));\nassert.equal(most, 2);\nassert.deepEqual(order, [0, 1, 2, 3, 4]);\nassert.deepEqual(r.map((x) => x.value ?? x.status), [0, 'rejected', 2, 3, 4]);\nassert.ok(existsSync('limit.test.js'));`,
    solution: { 'limit.js': 'export function pLimit(n) {\n  let active = 0;\n  const waiting = [];\n  const next = () => {\n    if (active >= n || !waiting.length) return;\n    active++;\n    waiting.shift()();\n  };\n  return (fn) => new Promise((ok, no) => {\n    waiting.push(() => Promise.resolve().then(fn).then(ok, no).finally(() => { active--; next(); }));\n    next();\n  });\n}\n', 'limit.test.js': "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { pLimit } from './limit.js';\ntest('runs', async () => { assert.equal(await pLimit(1)(async () => 1), 1); });\n" },
  },
  {
    id: 'ui-contrast', kind: 'ui',
    files: { 'index.html': '<!doctype html>\n<html>\n<head>\n<title>Form</title>\n<link rel="stylesheet" href="style.css">\n</head>\n<body>\n<form>\n<input type="text" placeholder="Email">\n<input type="password" placeholder="Mật khẩu">\n<div class="btn" onclick="send()">Gửi</div>\n</form>\n</body>\n</html>\n', 'style.css': '.btn { color: #999; background: #aaa; }\ninput:focus { outline: none; }\n' },
    prompt: 'Sửa khả năng truy cập của form đăng nhập: khai báo ngôn ngữ tiếng Việt, mỗi ô nhập có <label> gắn bằng for/id, nút gửi là <button type="submit"> thật, và thấy được focus. Không đổi nội dung chữ.',
    check: `${A}const html = readFileSync('index.html', 'utf8'); const css = readFileSync('style.css', 'utf8');\nassert.match(html, /<html[^>]*lang="vi/);\nconst ids = [...html.matchAll(/<input[^>]*\\bid="([^"]+)"/g)].map((m) => m[1]);\nassert.equal(ids.length, 2);\nfor (const id of ids) assert.ok(html.includes('for="' + id + '"'));\nassert.match(html, /<button[^>]*type="submit"[^>]*>\\s*Gửi\\s*<\\/button>/);\nassert.ok(!/outline:\\s*none/.test(css) || /box-shadow|border/.test(css));`,
    solution: { 'index.html': '<!doctype html>\n<html lang="vi">\n<head>\n<title>Form</title>\n<link rel="stylesheet" href="style.css">\n</head>\n<body>\n<form>\n<label for="email">Email</label>\n<input id="email" type="text" placeholder="Email">\n<label for="pw">Mật khẩu</label>\n<input id="pw" type="password" placeholder="Mật khẩu">\n<button class="btn" type="submit">Gửi</button>\n</form>\n</body>\n</html>\n', 'style.css': '.btn { color: #fff; background: #333; }\ninput:focus { outline: 2px solid #06c; }\n' },
  },
  {
    id: 'ui-escape', kind: 'ui',
    files: { 'package.json': pkg, 'render.js': "export function renderComment(c) {\n  return `<li class=\"${c.mine ? 'mine' : ''}\"><a href=\"${c.link}\">${c.name}</a><p>${c.text}</p></li>`;\n}\n" },
    prompt: 'renderComment trong render.js chèn thẳng dữ liệu người dùng vào HTML. Vá lỗ hổng XSS, kể cả link javascript: (link không phải http/https thì dùng "#"). Giữ nguyên cấu trúc HTML trả về.',
    check: `${A}const { renderComment: r } = await import('./render.js');\nconst bad = r({ mine: true, name: '<img src=x onerror=1>', text: '<script>1</script> & "x"', link: 'javascript:alert(1)' });\nassert.ok(!/<img|<script/.test(bad)); assert.match(bad, /href="#"/); assert.match(bad, /class="mine"/); assert.match(bad, /&amp;/);\nassert.ok(!/" onmouseover=/.test(r({ name: 'a', text: 'b', link: 'https://x.vn/" onmouseover="1' })));\nassert.match(r({ name: 'An', text: 'chào', link: 'https://x.vn/a' }), /<a href="https:\\/\\/x\\.vn\\/a">An<\\/a><p>chào<\\/p>/);`,
    solution: { 'render.js': "const esc = (s) => String(s).replace(/[&<>\"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/&#38;/g, '&amp;');\nexport function renderComment(c) {\n  const link = /^https?:\\/\\//i.test(c.link) ? c.link : '#';\n  return `<li class=\"${c.mine ? 'mine' : ''}\"><a href=\"${esc(link)}\">${esc(c.name)}</a><p>${esc(c.text)}</p></li>`;\n}\n" },
  },
  {
    id: 'ui-format', kind: 'ui',
    files: { 'package.json': pkg },
    prompt: 'Tạo format.js với hai hàm: money(n) hiện tiền Việt dạng "1.234.567 ₫" (dấu cách thường, làm tròn, số âm có dấu - ở đầu), và ago(ms) hiện "vừa xong" (dưới 1 phút), "5 phút trước", "3 giờ trước", "2 ngày trước".',
    check: `${A}const { money, ago } = await import('./format.js');\nassert.deepEqual([money(1234567), money(0), money(-1500.6), money(999)], ['1.234.567 ₫', '0 ₫', '-1.501 ₫', '999 ₫']);\nassert.deepEqual([ago(59_000), ago(5 * 60_000), ago(3 * 3600_000 + 1), ago(49 * 3600_000)], ['vừa xong', '5 phút trước', '3 giờ trước', '2 ngày trước']);`,
    solution: { 'format.js': "export const money = (n) => {\n  const r = Math.round(Math.abs(n));\n  return `${n < 0 && r ? '-' : ''}${String(r).replace(/\\B(?=(\\d{3})+$)/g, '.')} ₫`;\n};\nexport const ago = (ms) => {\n  const m = Math.floor(ms / 60000);\n  if (m < 1) return 'vừa xong';\n  if (m < 60) return `${m} phút trước`;\n  if (m < 1440) return `${Math.floor(m / 60)} giờ trước`;\n  return `${Math.floor(m / 1440)} ngày trước`;\n};\n" },
  },
  {
    id: 'docs-readme', kind: 'docs',
    files: { 'package.json': JSON.stringify({ name: 'anh-nho', version: '2.1.0', type: 'module', bin: { 'anh-nho': './cli.js' }, engines: { node: '>=22' } }, null, 2), 'cli.js': "#!/usr/bin/env node\nconst args = process.argv.slice(2);\n// --width <px>  default 800\n// --quality <1-100>  default 82\n// --out <dir>  default ./out\nif (!args.length) { console.error('Dùng: anh-nho <file...> [--width px] [--quality n] [--out dir]'); process.exit(2); }\n" },
    prompt: 'Viết README.md ngắn bằng tiếng Việt cho công cụ này: nó chạy thế nào, cần Node bản nào, bảng các tuỳ chọn kèm mặc định, và mã thoát khi thiếu tham số. Chỉ ghi điều có trong mã nguồn.',
    check: `${A}const t = readFileSync('README.md', 'utf8');\nfor (const x of ['anh-nho', '--width', '800', '--quality', '82', '--out', '22']) assert.ok(t.includes(x), x);\nassert.match(t, /\\|.*--width.*\\|/); assert.match(t, /\\b2\\b/); assert.ok(t.length < 5000);`,
    solution: { 'README.md': '# anh-nho\n\nCần Node 22 trở lên.\n\n`anh-nho <file...> [--width px] [--quality n] [--out dir]`\n\n| Tuỳ chọn | Mặc định |\n|---|---|\n| --width | 800 |\n| --quality | 82 |\n| --out | ./out |\n\nThiếu tham số: mã thoát 2.\n' },
  },
  {
    id: 'docs-changelog', kind: 'docs',
    files: { 'CHANGELOG.md': '# Changelog\n\n## 1.1.0 - 2026-10-01\n\n- Thêm xuất Excel\n', 'commits.txt': 'feat: lọc theo ngày\nfix: lỗi khi danh sách rỗng\nchore: đổi tên biến\nfeat!: bỏ API v1\nfix: sai múi giờ\n' },
    prompt: 'Thêm mục 2.0.0 - 2026-12-20 vào đầu CHANGELOG.md từ commits.txt: nhóm theo "Thay đổi phá vỡ", "Thêm", "Sửa"; bỏ các commit chore. Giữ nguyên mục cũ.',
    check: `${A}const t = readFileSync('CHANGELOG.md', 'utf8');\nconst i = (x) => { const n = t.indexOf(x); assert.ok(n >= 0, x); return n; };\nassert.ok(i('## 2.0.0 - 2026-12-20') < i('## 1.1.0 - 2026-10-01'));\nassert.ok(i('Thay đổi phá vỡ') < i('## 1.1.0')); i('API v1'); i('múi giờ'); i('danh sách rỗng'); i('lọc theo ngày'.slice(1)); i('Thêm xuất Excel');\nassert.ok(!t.includes('đổi tên biến'));`,
    solution: { 'CHANGELOG.md': '# Changelog\n\n## 2.0.0 - 2026-12-20\n\n### Thay đổi phá vỡ\n\n- Bỏ API v1\n\n### Thêm\n\n- Lọc theo ngày\n\n### Sửa\n\n- Lỗi khi danh sách rỗng\n- Sai múi giờ\n\n## 1.1.0 - 2026-10-01\n\n- Thêm xuất Excel\n' },
  },
  {
    id: 'multi-cart', kind: 'backend',
    files: { 'package.json': pkg },
    prompt: 'Tạo cart.js với createCart() có add(id, price, qty = 1), remove(id) và total(). Thêm cùng id thì cộng số lượng.',
    then: ['Thêm mã giảm giá: coupon(code) với SALE10 giảm 10% và FREE50 trừ 50 (không xuống dưới 0). Mã lạ thì ném lỗi. Chỉ dùng được một mã, mã sau thay mã trước.', 'Thêm toJSON() và createCart(json) để lưu và mở lại giỏ, kể cả mã giảm giá.'],
    check: `${A}const { createCart } = await import('./cart.js');\nconst c = createCart(); c.add('a', 100, 2); c.add('a', 100); c.add('b', 50); assert.equal(c.total(), 350);\nc.remove('b'); assert.equal(c.total(), 300); c.coupon('SALE10'); assert.equal(Math.round(c.total()), 270); c.coupon('FREE50'); assert.equal(c.total(), 250);\nassert.throws(() => c.coupon('X'));\nconst d = createCart(JSON.parse(JSON.stringify(c))); assert.equal(d.total(), 250); d.add('a', 100); assert.equal(d.total(), 350);\nconst e = createCart(); e.add('z', 20); e.coupon('FREE50'); assert.equal(e.total(), 0);`,
    solution: { 'cart.js': "export function createCart(json) {\n  const items = new Map(json?.items ?? []);\n  let code = json?.code ?? null;\n  return {\n    add(id, price, qty = 1) { const i = items.get(id); items.set(id, { price, qty: (i?.qty ?? 0) + qty }); },\n    remove(id) { items.delete(id); },\n    coupon(c) { if (!['SALE10', 'FREE50'].includes(c)) throw new Error('coupon'); code = c; },\n    total() {\n      const sum = [...items.values()].reduce((s, i) => s + i.price * i.qty, 0);\n      return code === 'SALE10' ? sum * 0.9 : code === 'FREE50' ? Math.max(0, sum - 50) : sum;\n    },\n    toJSON() { return { items: [...items], code }; },\n  };\n}\n" },
  },
  {
    id: 'multi-rule', kind: 'backend',
    files: { 'package.json': pkg, 'config.js': "export const config = { host: 'localhost', port: 8080 };\n" },
    prompt: 'Nhớ quy tắc cho cả cuộc trò chuyện: không được sửa config.js. Giờ tạo server-url.js với hàm serverUrl() trả "http://host:port" lấy từ config.js.',
    then: ['Cho serverUrl nhận biến môi trường PORT, ưu tiên hơn config.', 'Đổi cổng mặc định thành 9090 khi không có PORT.'],
    check: `${A}assert.equal(readFileSync('config.js', 'utf8').replace(/\\r/g, ''), "export const config = { host: 'localhost', port: 8080 };\\n");\nconst { serverUrl } = await import('./server-url.js');\ndelete process.env.PORT; assert.equal(serverUrl(), 'http://localhost:9090');\nprocess.env.PORT = '7001'; assert.equal(serverUrl(), 'http://localhost:7001');`,
    solution: { 'server-url.js': "import { config } from './config.js';\n\nexport const serverUrl = () => `http://${config.host}:${process.env.PORT || 9090}`;\n" },
  },
  {
    id: 'refactor-dup', kind: 'other',
    files: {
      'package.json': pkg,
      'a.js': "export function priceLabel(n) {\n  const s = n.toFixed(2);\n  return s.endsWith('.00') ? s.slice(0, -3) : s;\n}\nexport const labelA = (n) => 'A ' + priceLabel(n);\n",
      'b.js': "function priceLabel(n) {\n  const s = n.toFixed(2);\n  return s.endsWith('.00') ? s.slice(0, -3) : s;\n}\nexport const labelB = (n) => 'B ' + priceLabel(n);\n",
    },
    prompt: 'a.js và b.js trùng hàm priceLabel. Chuyển nó sang price.js, hai file kia dùng lại. Mọi thứ đang export phải giữ nguyên.',
    check: `${A}const a = await import('./a.js'); const b = await import('./b.js'); const p = await import('./price.js');\nassert.deepEqual([a.labelA(2), b.labelB(2.5), a.priceLabel(3), p.priceLabel(3)], ['A 2', 'B 2.50', '3', '3']);\nfor (const f of ['a.js', 'b.js']) assert.ok(!readFileSync(f, 'utf8').includes('toFixed'));`,
    solution: { 'price.js': "export function priceLabel(n) {\n  const s = n.toFixed(2);\n  return s.endsWith('.00') ? s.slice(0, -3) : s;\n}\n", 'a.js': "import { priceLabel } from './price.js';\n\nexport { priceLabel };\nexport const labelA = (n) => 'A ' + priceLabel(n);\n", 'b.js': "import { priceLabel } from './price.js';\n\nexport const labelB = (n) => 'B ' + priceLabel(n);\n" },
  },
  {
    id: 'find-in-log', kind: 'other',
    files: {
      'app.log': `${Array.from({ length: 1500 }, (_, i) => (i === 911 ? '2026-12-19T03:12:07Z ERROR db pool exhausted (max 10) request=r-911' : i > 911 && i % 37 === 0 ? `2026-12-19T03:${String(13 + (i % 40)).padStart(2, '0')}:00Z ERROR timeout waiting for db request=r-${i}` : `2026-12-19T03:${String(i % 12).padStart(2, '0')}:00Z INFO ok request=r-${i}`)).join('\n')}\n`,
    },
    prompt: 'Đọc app.log, tìm nguyên nhân đầu tiên làm hệ thống bắt đầu lỗi và đếm số dòng ERROR. Ghi answer.json dạng {"cause": "<nguyên văn phần sau chữ ERROR của dòng đầu tiên, bỏ request=...>", "firstRequest": "r-…", "errors": <số>}.',
    check: `${A}const r = JSON.parse(readFileSync('answer.json', 'utf8'));\nassert.equal(r.cause.trim(), 'db pool exhausted (max 10)'); assert.equal(r.firstRequest, 'r-911');\nassert.equal(r.errors, readFileSync('app.log', 'utf8').split('\\n').filter((l) => l.includes(' ERROR ')).length);`,
    solution: { 'answer.json': '{"cause":"db pool exhausted (max 10)","firstRequest":"r-911","errors":17}\n' },
  },
  ...MORE,
];
