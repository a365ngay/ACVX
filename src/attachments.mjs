/*
 * Files you attach to a chat message (pictures, documents, logs). They are kept outside the
 * project, in <hub>/attachments/<chat id>/, so the project folder stays clean, and the agent is
 * told where they are: Claude gets the folder with --add-dir and reads them (pictures too) with
 * its Read tool; Codex gets pictures with --image and reads other files by path.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

import { ensureDir } from './fsx.mjs';

export const MAX_ATTACHMENT = 20 * 1024 * 1024;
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
  if (bytes.length > MAX_ATTACHMENT) throw new Error('Tệp lớn hơn 20 MB');
  const dir = ensureDir(attachmentsDir(cfg, chatId));
  const clean = safeName(name);
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const id = `${stamp}-${randomBytes(3).toString('hex')}-${clean}`;
  writeFileSync(join(dir, id), bytes, { flag: 'wx' });
  return { id, name: clean, mime: mimeOf(clean), size: bytes.length, image: isImage(clean) };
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
