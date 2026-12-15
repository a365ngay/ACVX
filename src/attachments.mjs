/*
 * Files you attach to a chat message (pictures, documents, logs). They are kept outside the
 * project, in <hub>/attachments/<chat id>/, so the project folder stays clean, and the agent is
 * told where they are: Claude gets the folder with --add-dir and reads them (pictures too) with
 * its Read tool; Codex gets pictures with --image and reads other files by path.
 */
import { randomBytes } from 'node:crypto';
import { appendFileSync, createWriteStream, existsSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

import { ensureDir } from './fsx.mjs';

export const MAX_ATTACHMENT = 100 * 1024 * 1024;
export const MAX_ATTACHMENT_MB = MAX_ATTACHMENT / 1024 / 1024;
const TOO_BIG = `Tệp lớn hơn ${MAX_ATTACHMENT_MB} MB`;
export const MAX_PER_MESSAGE = 10;

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.json': 'application/json',
  '.log': 'text/plain', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const ID = /^\d{14}-[0-9a-f]{6}-[^\\/:*?"<>|]{1,120}$/;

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
  if (bytes.length > MAX_ATTACHMENT) throw new Error(TOO_BIG);
  const up = startAttachment(cfg, chatId, name);
  try { up.append(bytes); } catch (e) { up.abort(); throw e; }
  return up.finish();
}

/**
 * An attachment written to disk piece by piece, so a large file never sits whole in memory.
 * Pieces go to a hidden ".upload-*.part" file in the chat's folder (its name never matches an
 * attachment id, so it cannot be served or attached) that `finish` renames into place.
 */
export function startAttachment(cfg, chatId, name) {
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
      if (size + bytes.length > MAX_ATTACHMENT) throw new Error(TOO_BIG);
      appendFileSync(tmp, bytes);
      size += bytes.length;
    },
    /** Account for bytes another writer (a stream) put in `tmp`. */
    grew(n) {
      size += n;
      if (size > MAX_ATTACHMENT) throw new Error(TOO_BIG);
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

/** Save an uploaded stream (an HTTP request body) straight to disk, at most MAX_ATTACHMENT bytes. */
export async function saveAttachmentStream(cfg, chatId, name, stream) {
  const up = startAttachment(cfg, chatId, name);
  const out = createWriteStream(up.tmp, { flags: 'a' });
  try {
    for await (const chunk of stream) {
      up.grew(chunk.length);
      if (!out.write(chunk)) await new Promise((ok, fail) => { out.once('drain', ok); out.once('error', fail); });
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

/** The attachments a message names, checked to be this chat's own files: [{ id, name, path, mime, size, image }]. */
export function resolveAttachments(cfg, chatId, ids) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const dir = attachmentsDir(cfg, chatId);
  const out = [];
  for (const raw of ids.slice(0, MAX_PER_MESSAGE)) {
    const id = String(raw ?? '');
    if (!ID.test(id)) throw new Error('Tệp đính kèm không hợp lệ');
    const path = join(dir, id);
    if (!existsSync(path)) throw new Error(`Không còn tệp đính kèm ${id}`);
    const name = id.replace(/^\d{14}-[0-9a-f]{6}-/, '');
    out.push({ id, name, path, mime: mimeOf(name), size: statSync(path).size, image: isImage(name) });
  }
  return out;
}

/** Path of one attachment of a chat, or null (for serving it back to the page). */
export function attachmentPath(cfg, chatId, id) {
  if (!ID.test(String(id))) return null;
  const path = join(attachmentsDir(cfg, chatId), String(id));
  return existsSync(path) && readdirSync(attachmentsDir(cfg, chatId)).includes(String(id)) ? path : null;
}

const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** The note added to the message so the agent knows what was attached and where. */
export function attachmentNote(list) {
  if (!list?.length) return '';
  return [
    '[acm] Người dùng đính kèm các tệp sau (đọc trực tiếp theo đường dẫn; ảnh xem bằng công cụ đọc tệp/ảnh):',
    ...list.map((a) => `- ${a.path} (${a.name}, ${a.mime}, ${kb(a.size)})`),
  ].join('\n');
}
