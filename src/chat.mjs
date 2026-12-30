import { startLearning } from './learning/client.mjs';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

import { createChat, listChats, loadChat, readChatTranscript, saveChat } from './chats.mjs';
import { getProfile, loadConfig, loadState, resolveRunSettings, saveState } from './config.mjs';
import { recentSessions, searchMessages } from './history/indexer.mjs';
import {
  fmtTime, pickProfile, poolProfiles, refreshQuotas, resetProfiles, sendMessage, unavailableReason,
} from './orchestrator.mjs';
import { normalizeEffort, provider } from './providers.mjs';
import { closeWarmClaude } from './runners.mjs';
import { importSession, indexPath, openHubIndex } from './sessions.mjs';
import { c, pct, table } from './ui.mjs';

const HELP = `
Lệnh trong chat (gõ tin nhắn bình thường để gửi; dòng kết thúc bằng \\ để xuống dòng):
  /status              chat hiện tại, tài khoản, model, effort
  /pool                các tài khoản và trạng thái quota
  /quota               lấy quota mới nhất của mọi tài khoản
  /reset [tên|all]     bỏ trạng thái hết quota/cần đăng nhập
  /use <tên>           chọn tài khoản (vẫn tự chuyển khi hết quota)
  /auto                để acm tự chọn tài khoản
  /model <tên|default> model cho nền tảng đang dùng trong chat này
  /effort <mức|default> low | medium | high | xhigh | max | ultra (tự hạ theo model)
  /new [thư mục]       chat mới
  /chats               danh sách chat
  /open <id>           mở lại chat
  /resume <id>         nạp một phiên Claude/Codex cũ vào chat mới
  /search <từ khoá>    tìm trong toàn bộ lịch sử đã index
  /history [n]         n lượt gần nhất của chat này
  /exit                thoát
Ctrl+C khi agent đang chạy: dừng lượt đó.`;

function renderPool(cfg, state) {
  const rows = poolProfiles(cfg).map((p) => {
    const ps = state.profiles?.[p.name] ?? {};
    const settings = resolveRunSettings(cfg, p);
    const q = ps.quota;
    const quota = q?.error ? c.dim(q.error.slice(0, 40)) : (q?.windows ?? []).map((w) => `${w.name} ${Number.isFinite(w.usedPercent) ? `còn ${pct(Math.max(0, 100 - w.usedPercent))}` : pct(null)}${w.active === false ? c.dim('·chưa dùng') : w.resetsAt ? c.dim(`→${fmtTime(w.resetsAt)}`) : ''}`).join('  ');
    const why = unavailableReason(cfg, state, p);
    return [p.name, p.provider, settings.model ?? c.dim('mặc định'), settings.effort ?? c.dim('mặc định'), why ? c.yellow(why) : c.green('sẵn sàng'), quota || c.dim('chưa lấy')];
  });
  return table(rows, ['tài khoản', 'nền tảng', 'model', 'effort', 'trạng thái', 'quota']);
}

export async function runChat({ chatId, profileName, cwd, resumeId, once, env = process.env } = {}) {
  let cfg = loadConfig(env);
  if (!cfg) throw new Error('Chưa khởi tạo. Chạy: acm init');
  if (poolProfiles(cfg).length === 0) throw new Error('Chưa có tài khoản nào. Chạy: acm profile add ...');

  let chat;
  if (resumeId) {
    const r = await importSession(cfg, resumeId);
    chat = r.chat;
    console.log(c.dim(`Đã nạp ${r.messages} tin nhắn từ phiên ${r.provider} ${resumeId} (thư mục ${chat.cwd})`));
  } else if (chatId) {
    chat = loadChat(cfg, chatId);
  } else {
    chat = createChat(cfg, { cwd: resolve(cwd ?? process.cwd()), profile: null });
  }
  if (profileName) {
    getProfile(cfg, profileName);
    chat.current = profileName;
    chat.pinned = true;
    saveChat(cfg, chat);
  }

  // Quietly learn every account's quota so the first pick already avoids exhausted ones.
  const quotaWarmup = refreshQuotas(cfg, loadState(env)).then((st) => {
    const fresh = loadState(env);
    for (const [name, ps] of Object.entries(st.profiles)) {
      fresh.profiles[name] = { ...(fresh.profiles[name] ?? {}), quota: ps.quota };
    }
    saveState(fresh, env);
  }).catch(() => {});

  const inject = !once && process.stdin.isTTY ? { fn: null } : null;
  const handed = new Map();
  let serial = 0;
  let controller = null;
  let streamedSomething = false;
  const ui = {
    status: (t) => process.stdout.write(`${c.dim(`▸ ${t}`)}\n`),
    warn: (t) => process.stdout.write(`${c.yellow(`⚠ ${t}`)}\n`),
    event: (ev) => {
      if (ev.type === 'inject') handed.delete(ev.id);
      if (ev.type === 'text') {
        process.stdout.write(`${ev.text}\n`);
        streamedSomething = true;
      } else if (ev.type === 'tool') {
        process.stdout.write(`${c.dim(`  ⚙ ${ev.name}${ev.detail ? `: ${ev.detail}` : ''}`)}\n`);
      } else if (ev.type === 'rate' && ev.rateLimit?.status === 'allowed_warning') {
        process.stdout.write(`${c.yellow(`  ⚠ sắp hết quota (${ev.rateLimit.type ?? ''})`)}\n`);
      }
    },
  };

  const send = async (text) => {
    await quotaWarmup;
    cfg = loadConfig(env);
    controller = new AbortController();
    streamedSomething = false;
    const res = await sendMessage(cfg, chat, text, { ui, signal: controller.signal, env, inject });
    if (handed.size) {
      inbox.unshift(...handed.values());
      handed.clear();
    }
    controller = null;
    if (res.ok) {
      if (!streamedSomething && res.text) console.log(res.text);
      if (res.cost) console.log(c.dim(`  (${res.profile} · $${res.cost.toFixed(4)})`));
    } else if (res.aborted) {
      console.log(c.yellow('Đã dừng lượt này.'));
    } else {
      console.log(c.red(`✗ ${res.error.message}`));
    }
    return res;
  };

  if (once) {
    const res = await send(once);
    return res.ok ? 0 : 1;
  }

  const header = () => {
    const transcript = readChatTranscript(cfg, chat.id);
    console.log(c.bold(`acm chat ${chat.id}`) + c.dim(` · ${chat.cwd} · ${transcript.length} tin nhắn · /help để xem lệnh`));
    if (chat.title) console.log(c.dim(`  ${chat.title}`));
  };
  header();

  const isTTY = Boolean(process.stdin.isTTY);
  const stopLearning = startLearning(() => cfg);
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: isTTY, historySize: 500 });
  rl.on('SIGINT', () => {
    if (controller) {
      controller.abort();
    } else {
      rl.close();
    }
  });

  // Lines go through a queue: a pasted multi-line prompt (lines arriving within a few ms) becomes
  // one message. Only interactive text can interrupt a turn. Commands and pipes stay ordered.
  const inbox = [];
  let pasteBuf = [];
  let pasteTimer = null;
  let closed = false;
  let waiter = null;
  const deliver = () => {
    if (waiter && (inbox.length || closed)) {
      const w = waiter;
      waiter = null;
      w(inbox.length ? inbox.shift() : undefined);
    }
  };
  const flushPaste = () => {
    pasteTimer = null;
    if (pasteBuf.length) {
      const line = pasteBuf.join('\n');
      const text = line.trim();
      const id = 'tty-' + ++serial;
      if (!inbox.length && text && !text.startsWith('/') && !line.endsWith('\\') && inject?.fn?.(text, id)) {
        handed.set(id, line);
      } else inbox.push(line);
    }
    pasteBuf = [];
    deliver();
  };
  rl.on('line', (line) => {
    if (!isTTY) {
      inbox.push(line);
      deliver();
      return;
    }
    pasteBuf.push(line);
    clearTimeout(pasteTimer);
    pasteTimer = setTimeout(flushPaste, 30);
  });
  rl.on('close', () => {
    if (pasteTimer) { clearTimeout(pasteTimer); flushPaste(); }
    closed = true;
    deliver();
  });
  const nextInput = (prompt) => new Promise((res) => {
    if (inbox.length) return res(inbox.shift());
    if (closed) return res(undefined);
    waiter = res;
    if (isTTY) {
      rl.setPrompt(prompt);
      rl.prompt();
    }
  });
  const promptText = () => {
    const st = loadState(env);
    const next = pickProfile(cfg, st, chat);
    const label = next ? `${next.name}${chat.pinned && next.name === chat.current ? '*' : ''}` : 'hết quota';
    return `${c.cyan(label)} ${c.bold('›')} `;
  };

  const commands = {
    help: () => console.log(HELP),
    status: () => {
      const st = loadState(env);
      const next = pickProfile(cfg, st, chat);
      console.log(`chat ${chat.id} · ${chat.cwd}`);
      console.log(`tài khoản kế tiếp: ${next?.name ?? '—'}${chat.pinned ? ' (đã chọn tay)' : ' (tự động)'}`);
      if (next) {
        const s = resolveRunSettings(cfg, next, chat.overrides);
        console.log(`model: ${s.model ?? 'mặc định'} · effort: ${s.effort ?? 'mặc định'}`);
      }
      for (const [prov, v] of Object.entries(chat.vendors)) console.log(c.dim(`phiên ${prov}: ${v.id} (đồng bộ tới lượt ${v.synced})`));
    },
    pool: () => console.log(renderPool(cfg, loadState(env))),
    quota: async () => {
      const st = loadState(env);
      await refreshQuotas(cfg, st);
      saveState(st, env);
      console.log(renderPool(cfg, st));
    },
    reset: (arg) => {
      const st = loadState(env);
      const names = !arg || arg === 'all' ? poolProfiles(cfg).map((p) => p.name) : [arg];
      resetProfiles(st, names);
      saveState(st, env);
      console.log(`Đã reset: ${names.join(', ')}`);
    },
    use: (arg) => {
      if (!arg) return console.log('Dùng: /use <tên tài khoản>');
      getProfile(cfg, arg);
      chat.current = arg;
      chat.pinned = true;
      saveChat(cfg, chat);
      const why = unavailableReason(cfg, loadState(env), cfg.profiles[arg] && { name: arg, ...cfg.profiles[arg] });
      console.log(`Dùng ${arg}${why ? c.yellow(` (hiện ${why}, ACVX sẽ chuyển tạm)`) : ''}`);
    },
    auto: () => {
      chat.pinned = false;
      saveChat(cfg, chat);
      console.log('acm tự chọn tài khoản.');
    },
    model: (arg) => {
      const cur = pickProfile(cfg, loadState(env), chat);
      if (!cur) return console.log('Không có tài khoản khả dụng');
      const o = (chat.overrides.byProvider[cur.provider] ??= {});
      if (!arg || arg === 'default') delete o.model; else o.model = arg;
      saveChat(cfg, chat);
      console.log(`Model ${provider(cur.provider).label} trong chat này: ${o.model ?? 'mặc định'}`);
    },
    effort: (arg) => {
      const cur = pickProfile(cfg, loadState(env), chat);
      if (!cur) return console.log('Không có tài khoản khả dụng');
      const o = (chat.overrides.byProvider[cur.provider] ??= {});
      if (!arg || arg === 'default') delete o.effort;
      else o.effort = normalizeEffort(cur.provider, arg);
      saveChat(cfg, chat);
      console.log(`Effort ${provider(cur.provider).label} trong chat này: ${o.effort ?? 'mặc định'}`);
    },
    new: (arg) => {
      chat = createChat(cfg, { cwd: resolve(arg || chat.cwd), profile: null });
      header();
    },
    chats: () => {
      const rows = listChats(cfg).slice(0, 20).map((x) => [x.id, x.updatedAt?.slice(0, 16).replace('T', ' '), x.current ?? '', (x.title ?? '').slice(0, 50), x.cwd]);
      console.log(table(rows, ['id', 'cập nhật', 'tài khoản', 'tiêu đề', 'thư mục']));
    },
    open: (arg) => {
      chat = loadChat(cfg, arg);
      header();
    },
    resume: async (arg) => {
      if (!arg) return console.log('Dùng: /resume <id phiên Claude/Codex/Gemini>');
      const r = await importSession(cfg, arg);
      chat = r.chat;
      console.log(c.dim(`Đã nạp ${r.messages} tin nhắn từ phiên ${r.provider}.`));
      header();
    },
    search: (arg) => {
      if (!existsSync(indexPath(cfg))) return console.log('Chưa có chỉ mục. Thoát ra chạy: acm index');
      const db = openHubIndex(cfg);
      try {
        const rows = arg ? searchMessages(db, arg, { limit: 15 }) : recentSessions(db, { limit: 15 });
        for (const r of rows) console.log(`${c.cyan(r.id.slice(0, 8))} ${c.dim(r.provider)} ${(r.title ?? '').slice(0, 50)}\n   ${c.dim(r.snip ?? r.cwd ?? '')}`);
        console.log(c.dim('Nạp một phiên: /resume <id>'));
      } finally {
        db.close();
      }
    },
    history: (arg) => {
      const n = Number(arg) || 10;
      for (const e of readChatTranscript(cfg, chat.id).slice(-n)) {
        console.log(`${e.role === 'user' ? c.bold('Bạn') : c.magenta(e.profile ?? e.provider ?? 'agent')}: ${e.text.slice(0, 500)}`);
      }
    },
  };

  let pending = '';
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const line = await nextInput(pending ? c.dim('… ') : promptText());
    if (line === undefined) break;
    if (line.endsWith('\\')) {
      pending += `${line.slice(0, -1)}\n`;
      continue;
    }
    const text = (pending + line).trim();
    pending = '';
    if (!text) continue;
    if (text.startsWith('/') && !text.includes('\n')) {
      const [cmd, ...rest] = text.slice(1).split(/\s+/);
      if (cmd === 'exit' || cmd === 'quit') break;
      const fn = commands[cmd];
      if (!fn) {
        console.log(`Không có lệnh /${cmd}. Gõ /help`);
        continue;
      }
      try {
        await fn(rest.join(' ').trim());
      } catch (error) {
        console.log(c.red(error.message));
      }
      continue;
    }
    await send(text);
  }
  stopLearning();
  if (!closed) rl.close();
  closeWarmClaude();
  return 0;
}
