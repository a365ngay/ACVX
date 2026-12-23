/*
 * Files you attach to a chat message (pictures, documents, logs). They are kept outside the
 * project, in <hub>/attachments/<chat id>/, so the project folder stays clean, and the agent is
 * told where they are: Claude gets the folder with --add-dir and reads them (pictures too) with
 * its Read tool; Codex gets pictures with --image and reads other files by path.
 */
import { randomBytes } from 'node:crypto';
import { appendFileSync, cpSync, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';

import { ensureDir, readJsonOr, writeJsonAtomic } from './fsx.mjs';
import { movesOf, pathNow } from './path-map.mjs';

// Like the Claude / Codex apps, a file from this computer has no size limit: it is streamed to disk,
// never held whole in memory, and the agent reads it by path. Only the phone relay keeps a cap.
export const MAX_REMOTE_ATTACHMENT = 100 * 1024 * 1024;
export const MAX_PER_MESSAGE = 10;
// a dropped folder is one attachment; this many files at most (a stray node_modules is not a message)
export const MAX_FOLDER_FILES = 5000;

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.json': 'application/json',
  '.log': 'text/plain', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
export const ATTACHMENT_ID = /^\d{14}-[0-9a-f]{6}-[^\\/:*?"<>|]{1,120}$/;

export function attachmentsDir(cfg, chatId) {
  if (!/^[0-9a-zA-Z-]{1,40}$/.test(String(chatId))) throw new Error('Id chat không hợp lệ');
  return join(cfg.hub, 'attachments', chatId);
}

/** A file name safe on every platform, keeping the extension. */
export function safeName(name) {
  const base = String(name ?? '').split(/[\\/]/).pop().normalize('NFC')
    .replace(/[\x00-\x1f\\/:*?"<>|]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '').slice(-120);
  return base || 'tep';
}

export const isImage = (name) => IMAGE.has(extname(String(name)).toLowerCase());
export const mimeOf = (name) => MIME[extname(String(name)).toLowerCase()] ?? 'application/octet-stream';

/** Save one uploaded file. Returns { id, name, mime, size, image }. */
export function saveAttachment(cfg, chatId, name, bytes) {
  if (!bytes?.length) throw new Error('Tệp trống');
  const up = startAttachment(cfg, chatId, name);
  try { up.append(bytes); } catch (e) { up.abort(); throw e; }
  return up.finish();
}

/**
 * An attachment written to disk piece by piece, so a large file never sits whole in memory.
 * Pieces go to a hidden ".upload-*.part" file in the chat's folder (its name never matches an
 * attachment id, so it cannot be served or attached) that `finish` renames into place.
 */
export function startAttachment(cfg, chatId, name, { max = Infinity } = {}) {
  const TOO_BIG = `Tệp lớn hơn ${Math.round(max / 1024 / 1024)} MB`;
  const dir = ensureDir(attachmentsDir(cfg, chatId));
  const clean = safeName(name);
  const tmp = join(dir, `.upload-${randomBytes(8).toString('hex')}.part`);
  writeFileSync(tmp, '', { flag: 'wx' });
  let size = 0;
  let done = false;
  const abort = () => { if (!done) { done = true; rmSync(tmp, { force: true }); } };
  return {
    tmp,
    get size() { return size; },
    append(bytes) {
      if (done) throw new Error('Tệp đã đóng');
      if (size + bytes.length > max) throw new Error(TOO_BIG);
      appendFileSync(tmp, bytes);
      size += bytes.length;
    },
    /** Account for bytes another writer (a stream) put in `tmp`. */
    grew(n) {
      size += n;
      if (size > max) throw new Error(TOO_BIG);
    },
    finish() {
      if (done) throw new Error('Tệp đã đóng');
      if (!size) { abort(); throw new Error('Tệp trống'); }
      const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
      const id = `${stamp}-${randomBytes(3).toString('hex')}-${clean}`;
      const path = join(dir, id);
      if (existsSync(path)) { abort(); throw new Error('Trùng tên tệp đính kèm'); }
      renameSync(tmp, path);
      done = true;
      return { id, name: clean, mime: mimeOf(clean), size, image: isImage(clean) };
    },
    abort,
  };
}

/** Save an uploaded stream (an HTTP request body) straight to disk. */
export async function saveAttachmentStream(cfg, chatId, name, stream) {
  return pipeTo(startAttachment(cfg, chatId, name), stream);
}

async function pipeTo(up, stream) {
  const out = createWriteStream(up.tmp, { flags: 'a' });
  try {
    for await (const chunk of stream) {
      up.grew(chunk.length);
      if (!out.write(chunk)) {
        // both listeners go away together: a multi-GB file waits for drain thousands of times
        await new Promise((ok, fail) => {
          const drained = () => { out.off('error', failed); ok(); };
          const failed = (e) => { out.off('drain', drained); fail(e); };
          out.once('drain', drained);
          out.once('error', failed);
        });
      }
    }
    await new Promise((ok, fail) => out.end((e) => (e ? fail(e) : ok())));
    return up.finish();
  } catch (e) {
    out.destroy();
    await new Promise((ok) => (out.closed ? ok() : out.once('close', ok)));
    up.abort();
    throw e;
  }
}

/* ---- folders ----
 * A dropped folder becomes one attachment: a directory <id> in the chat's attachments folder, its
 * files uploaded one by one under their relative paths. The agent gets the folder's path. */

/** One path segment of a file inside a dropped folder: dot files keep their dot, "." and ".." never pass. */
function folderSegment(seg) {
  const s = String(seg ?? '').normalize('NFC').replace(/[\x00-\x1f\\/:*?"<>|]/g, '_').replace(/[.\s]+$/g, '').slice(-120);
  if (!s || /^\.+$/.test(s)) throw new Error('Đường dẫn tệp trong thư mục không hợp lệ');
  return s;
}

/** Make the directory of a dropped folder. Returns its id (used like a file attachment's id). */
export function startFolder(cfg, chatId, name) {
  const dir = ensureDir(attachmentsDir(cfg, chatId));
  const clean = safeName(name);
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const id = `${stamp}-${randomBytes(3).toString('hex')}-${clean}`;
  mkdirSync(join(dir, id));
  return { id, name: clean };
}

/** Save one file of a dropped folder (rel: its path inside the folder, "/"-separated). Empty files are kept. */
export async function saveFolderFileStream(cfg, chatId, folderId, rel, stream) {
  if (!ATTACHMENT_ID.test(String(folderId))) throw new Error('Thư mục đính kèm không hợp lệ');
  const root = join(attachmentsDir(cfg, chatId), String(folderId));
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error('Không còn thư mục đính kèm này');
  const segs = String(rel ?? '').split(/[\\/]+/).filter(Boolean).map(folderSegment);
  if (!segs.length || segs.length > 64) throw new Error('Đường dẫn tệp trong thư mục không hợp lệ');
  if (countFiles(root, MAX_FOLDER_FILES + 1) >= MAX_FOLDER_FILES) throw new Error(`Thư mục quá ${MAX_FOLDER_FILES} tệp`);
  const target = join(root, ...segs);
  if (existsSync(target)) throw new Error('Trùng tệp trong thư mục');
  const tmp = join(root, `.upload-${randomBytes(8).toString('hex')}.part`);
  writeFileSync(tmp, '', { flag: 'wx' });
  let size = 0;
  const up = { tmp, grew: (n) => { size += n; }, abort: () => rmSync(tmp, { force: true }),
    finish: () => { mkdirSync(dirname(target), { recursive: true }); renameSync(tmp, target); return { path: segs.join('/'), size }; } };
  return pipeTo(up, stream);
}

/** Files under a folder (stops counting at `stop`), skipping unfinished uploads. */
function countFiles(dir, stop = Infinity) {
  let n = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (n >= stop) return;
      if (e.isDirectory()) walk(join(d, e.name));
      else if (!e.name.startsWith('.upload-')) n++;
    }
  };
  walk(dir);
  return n;
}

function folderSize(dir) {
  let size = 0;
  let files = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (files > MAX_FOLDER_FILES) return;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (!e.name.startsWith('.upload-')) { files++; size += statSync(p).size; }
    }
  };
  walk(dir);
  return { size, files };
}

/* ---- linked files ----
 * In the desktop app a dropped or picked file comes with its real path (src-tauri file_paths.rs).
 * Like the Claude / Codex apps, nothing is copied then: the chat keeps a link (<dir>/.links.json,
 * id -> absolute path) and the agent is pointed at the original file or folder. */

const linksFile = (cfg, chatId) => join(attachmentsDir(cfg, chatId), '.links.json');
const readLinks = (cfg, chatId) => readJsonOr(linksFile(cfg, chatId), {}) ?? {};

/** Link files / folders of this computer to a chat by path. Returns the resolved attachments. */
export function linkAttachments(cfg, chatId, paths) {
  if (!Array.isArray(paths) || !paths.length) throw new Error('Không có đường dẫn');
  ensureDir(attachmentsDir(cfg, chatId));
  const links = readLinks(cfg, chatId);
  const ids = [];
  for (const raw of paths.slice(0, MAX_PER_MESSAGE)) {
    const p = String(raw ?? '');
    if (!p || p.length > 4000 || !isAbsolute(p) || /[\x00-\x1f]/.test(p)) throw new Error('Đường dẫn không hợp lệ');
    const abs = resolve(p);
    if (!existsSync(abs)) throw new Error(`Không tìm thấy ${abs}`);
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const id = `${stamp}-${randomBytes(3).toString('hex')}-${safeName(basename(abs) || abs)}`;
    links[id] = abs;
    ids.push(id);
  }
  writeJsonAtomic(linksFile(cfg, chatId), links);
  return resolveAttachments(cfg, chatId, ids);
}

/** Give a new chat (a branch) the attachments of another chat that these ids name: links stay links, files are copied. */
export function copyAttachments(cfg, fromChat, toChat, ids) {
  const want = [...new Set(ids)].filter((id) => ATTACHMENT_ID.test(String(id)));
  if (!want.length) return;
  const from = attachmentsDir(cfg, fromChat);
  const to = ensureDir(attachmentsDir(cfg, toChat));
  const old = readLinks(cfg, fromChat);
  const links = readLinks(cfg, toChat);
  for (const id of want) {
    if (Object.hasOwn(old, id)) links[id] = old[id];
    else if (existsSync(join(from, id))) cpSync(join(from, id), join(to, id), { recursive: true, errorOnExist: false });
  }
  if (Object.keys(links).length) writeJsonAtomic(linksFile(cfg, toChat), links);
}

function describe(id, path, name, linked) {
  if (statSync(path).isDirectory()) {
    const { size, files } = folderSize(path);
    return { id, name, path, mime: 'inode/directory', size, image: false, folder: true, files, ...(linked ? { linked: true } : {}) };
  }
  return { id, name, path, mime: mimeOf(name), size: statSync(path).size, image: isImage(name), ...(linked ? { linked: true } : {}) };
}

/** The attachments a message names, checked to be this chat's own files: [{ id, name, path, mime, size, image, folder?, files?, linked? }]. */
export function resolveAttachments(cfg, chatId, ids) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const dir = attachmentsDir(cfg, chatId);
  const links = readLinks(cfg, chatId);
  const out = [];
  for (const raw of ids.slice(0, MAX_PER_MESSAGE)) {
    const id = String(raw ?? '');
    if (!ATTACHMENT_ID.test(id)) throw new Error('Tệp đính kèm không hợp lệ');
    const name = id.replace(/^\d{14}-[0-9a-f]{6}-/, '');
    const linked = Object.hasOwn(links, id) ? pathNow(movesOf(cfg.hub), links[id]) : null; // in a project that got another folder: where it is now
    const path = linked ?? join(dir, id);
    if (!existsSync(path)) throw new Error(linked ? `Không còn ${linked}` : `Không còn tệp đính kèm ${id}`);
    out.push(describe(id, path, name, Boolean(linked)));
  }
  return out;
}

/** Path of one attachment of a chat, or null (for serving it back to the page). */
export function attachmentPath(cfg, chatId, id) {
  if (!ATTACHMENT_ID.test(String(id))) return null;
  // a linked picture is shown back too (only pictures: a link may point anywhere on this computer)
  const links = readLinks(cfg, chatId);
  const linked = Object.hasOwn(links, String(id)) ? links[String(id)] : null;
  if (linked) return isImage(linked) && existsSync(linked) && statSync(linked).isFile() ? linked : null;
  const path = join(attachmentsDir(cfg, chatId), String(id));
  return existsSync(path) && !statSync(path).isDirectory() && readdirSync(attachmentsDir(cfg, chatId)).includes(String(id)) ? path : null;
}

const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** The note added to the message so the agent knows what was attached and where. */
export function attachmentNote(list) {
  if (!list?.length) return '';
  return [
    '[acm] Người dùng đính kèm các tệp sau (đọc trực tiếp theo đường dẫn; ảnh xem bằng công cụ đọc tệp/ảnh):',
    ...list.map((a) => (a.folder
      ? `- ${a.path} (thư mục ${a.name}, ${a.files ?? '?'} tệp, ${kb(a.size)}; xem cấu trúc bằng công cụ liệt kê/tìm tệp rồi đọc các tệp cần)`
      : `- ${a.path} (${a.name}, ${a.mime}, ${kb(a.size)})`) + (a.linked ? ' [bản gốc trên máy người dùng: chỉ đọc, đừng sửa/xoá/di chuyển trừ khi được yêu cầu]' : '')),
  ].join('\n');
}
