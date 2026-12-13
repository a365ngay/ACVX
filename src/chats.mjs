import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { ensureDir, readJson, writeJsonAtomic } from './fsx.mjs';

/**
 * An acm chat is the one conversation you talk to. It owns its own transcript (the shared history
 * every agent can be caught up from) and remembers the native session id each platform used, so a
 * platform that comes back resumes its own conversation instead of starting over.
 */
export function chatsDir(cfg) {
  return ensureDir(join(cfg.hub, 'chats'));
}

export function chatPaths(cfg, id) {
  const dir = chatsDir(cfg);
  return { meta: join(dir, `${id}.json`), transcript: join(dir, `${id}.jsonl`), queue: join(dir, `${id}.queue`) };
}

/*
 * Messages you send while a turn is running wait in the chat's queue and go out as the next turn
 * when it ends. Kept in their own file (not the chat's .json): the running turn saves its own copy
 * of the chat when it ends and would drop anything added to that file meanwhile.
 */
export const QUEUE_MAX = 20;

export function readQueue(cfg, id) {
  const q = readJson(chatPaths(cfg, id).queue);
  return Array.isArray(q) ? q : [];
}

export function writeQueue(cfg, id, items) {
  const file = chatPaths(cfg, id).queue;
  if (items.length) writeJsonAtomic(file, items.slice(0, QUEUE_MAX));
  else rmSync(file, { force: true });
}

export function createChat(cfg, { cwd, title = null, profile = null }) {
  const id = randomUUID().slice(0, 8);
  const now = new Date().toISOString();
  const chat = {
    id, title, cwd, createdAt: now, updatedAt: now,
    current: profile, pinned: Boolean(profile),
    vendors: {},
    overrides: { byProvider: {} },
    imported: null,
  };
  saveChat(cfg, chat);
  return chat;
}

export function saveChat(cfg, chat) {
  chat.updatedAt = new Date().toISOString();
  writeJsonAtomic(chatPaths(cfg, chat.id).meta, chat);
}

export function loadChat(cfg, idOrPrefix) {
  const dir = chatsDir(cfg);
  const exact = join(dir, `${idOrPrefix}.json`);
  if (existsSync(exact)) return readJson(exact);
  const hits = readdirSync(dir).filter((f) => f.endsWith('.json') && f.startsWith(idOrPrefix));
  if (hits.length === 1) return readJson(join(dir, hits[0]));
  if (hits.length > 1) throw new Error(`Id chat "${idOrPrefix}" khớp nhiều chat`);
  throw new Error(`Không có chat "${idOrPrefix}"`);
}

export function listChats(cfg) {
  const dir = chatsDir(cfg);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson(join(dir, f)))
    .filter(Boolean)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

/**
 * Delete an acm chat: its two files move to <hub>/trash/chats (restore by moving them back).
 * The native Claude/Codex sessions it used are left alone: they belong to those agents' history.
 */
export function deleteChat(cfg, id) {
  const chat = loadChat(cfg, id);
  const trash = ensureDir(join(cfg.hub, 'trash', 'chats'));
  const p = chatPaths(cfg, chat.id);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const f of [p.meta, p.transcript]) {
    if (existsSync(f)) renameSync(f, join(trash, `${stamp}-${f.split(/[\\/]/).pop()}`));
  }
  rmSync(p.queue, { force: true }); // unsent messages are not kept with a deleted chat
  return { id: chat.id, trash };
}

function trashDir(cfg) {
  return join(cfg.hub, 'trash', 'chats');
}

/** Deleted chats, newest first: { key, id, title, cwd, deletedAt, messages }. */
export function listTrash(cfg) {
  const dir = trashDir(cfg);
  if (!existsSync(dir)) return [];
  const out = [];
  for (const f of readdirSync(dir)) {
    const m = /^(.+)-([0-9a-f]{8})\.json$/.exec(f);
    if (!m) continue;
    const meta = readJson(join(dir, f)) ?? {};
    const tr = join(dir, `${m[1]}-${m[2]}.jsonl`);
    const messages = existsSync(tr) ? readFileSync(tr, 'utf8').split('\n').filter(Boolean).length : 0;
    // stamp was made from an ISO time with : and . replaced by -
    const iso = m[1].replace(/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, '$1:$2:$3.$4Z');
    out.push({ key: `${m[1]}-${m[2]}`, id: m[2], title: meta.title ?? null, cwd: meta.cwd ?? null, deletedAt: iso, messages });
  }
  return out.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
}

/** Move a deleted chat back. Refuses when a chat with the same id exists again. */
export function restoreChat(cfg, key) {
  if (!/^[0-9TZ-]+-[0-9a-f]{8}$/.test(String(key))) throw new Error('Mục thùng rác không hợp lệ');
  const dir = trashDir(cfg);
  const id = key.slice(-8);
  const src = { meta: join(dir, `${key}.json`), transcript: join(dir, `${key}.jsonl`) };
  if (!existsSync(src.meta)) throw new Error('Không còn mục này trong thùng rác');
  const dst = chatPaths(cfg, id);
  if (existsSync(dst.meta)) throw new Error(`Đã có chat ${id}, không khôi phục đè lên được`);
  renameSync(src.meta, dst.meta);
  if (existsSync(src.transcript)) renameSync(src.transcript, dst.transcript);
  return loadChat(cfg, id);
}

export function readChatTranscript(cfg, id) {
  const file = chatPaths(cfg, id).transcript;
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

export function appendChatTranscript(cfg, id, entries) {
  const file = chatPaths(cfg, id).transcript;
  appendFileSync(file, entries.map((e) => `${JSON.stringify(e)}\n`).join(''));
}
