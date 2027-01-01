#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { runChat } from '../src/chat.mjs';
import { startChrome } from '../src/chrome.mjs';
import { listChats, loadChat } from '../src/chats.mjs';
import { verifyLog } from '../src/claim-log.mjs';
import { LOG_NOTES, LOG_WHYS } from '../src/web/public/claim-words.js';
import { getProfile, listProfiles, loadState, requireConfig, saveConfig, saveState } from '../src/config.mjs';
import { indexAll, indexStats, recentSessions, searchMessages } from '../src/history/indexer.mjs';
import { readTranscript } from '../src/history/parse.mjs';
import { externalConfig } from '../src/history/sources.mjs';
import { addPreset, addServer, desktopConfirm, desktopQuestion, isDesktopDef, presetServer, removeServer, syncAll } from '../src/mcp.mjs';
import { fmtTime, poolProfiles, refreshQuotas, resetProfiles, unavailableReason } from '../src/orchestrator.mjs';
import { configFile } from '../src/paths.mjs';
import { accountIdentity, addProfileWithCli, doctor, initAcm, linkProfile, profileEnv, removeProfile, readApiKey, renameProfile, saveApiKey, useGeminiKeyAuth } from '../src/profiles.mjs';
import { BACKENDS, agentKind, kindLabel, normalizeEffort, provider } from '../src/providers.mjs';
import { prepareProfile } from '../src/mcp.mjs';
import { indexPath, locateTranscript, openHubIndex } from '../src/sessions.mjs';
import { resolveBin, runInteractive } from '../src/spawnx.mjs';
import { canAutoInstall, installCli } from '../src/cli-install.mjs';
import { forgetAgyStatus } from '../src/agy.mjs';
import { installApp, openBackend, runApp } from '../src/app.mjs';
import { applyLibrary, autoLibrary, formatWarnings, scanLibrary, setLibraryAuto, undoLibrary } from '../src/library.mjs';
import { fixClaudeCosts } from '../src/cost-fix.mjs';
import { PACK_EXT, exportPack, importPack, inspectPack, suggestMap } from '../src/transfer.mjs';
import { c, leftLine, table } from '../src/ui.mjs';

const USAGE = `acm — một cửa chat cho Claude Code + Codex, nhiều tài khoản, chung lịch sử, tự chuyển khi hết quota

Khởi tạo
  acm init [--hub <thư mục chung>]        nhận tài khoản đang đăng nhập sẵn, tạo thư mục chung
  acm profile add <tên> --provider claude|codex|gemini|glm|deepseek|custom [--key k] [--base-url u]
                    [--model m] [--effort e] [--priority n] [--login]
  acm profile key <tên> <api key>          lưu API key (GLM, DeepSeek, dịch vụ tuỳ chỉnh, Gemini)
  acm profile list | link <tên>|--all | remove <tên> | enable <tên> | disable <tên>
  acm profile rename <tên cũ> <tên mới>     đổi tên (thư mục đăng nhập giữ nguyên)
  acm profile set <tên> model=<m> effort=<e> priority=<n>
  acm login <tên> [--device-auth]          đăng nhập qua trình duyệt (claude / codex / agy / zcli); Gemini chỉ dùng API key: acm profile key
  acm doctor                               kiểm tra link lịch sử và đăng nhập
  acm claims [id chat]                     kiểm tra nhật ký đối chiếu lời agent có bị sửa sau đó không

Chat (một cửa duy nhất)
  acm app                                  mở app (cửa sổ riêng, server chạy ngầm, tự tắt khi đóng)
  acm install-app [--no-desktop]           tạo shortcut "acm" ở Start Menu + Desktop (Windows)
  acm ui [--port 4317] [--no-open]         chỉ chạy server web (127.0.0.1)
  acm chat [--cwd dir] [--profile tên] [--chat id] [--resume <id phiên cũ>]
  acm ask "tin nhắn" [--cwd dir] [--profile tên] [--chat id]
  acm run <tên> [-- tham số CLI]           mở giao diện gốc của claude/codex bằng tài khoản đó

Quota & điều phối
  acm quota [--json]                       quota từng tài khoản và giờ reset
  acm reset [tên|--all]                    bỏ trạng thái hết quota / cần đăng nhập
  acm pool [--order a,b,c] [--strategy priority|least-used|reset-soon] [--cross on|off] [--switch-at 98]
  acm config get [khoá] | set <khoá> <giá trị>    vd: set providers.claude.model opus

Lịch sử
  acm fix-costs [--dry-run]                tính lại chi phí Claude cũ bị cộng dồn (có sao lưu)
  acm index [--provider p] [--limit n]     nạp toàn bộ lịch sử Claude + Codex vào chỉ mục
  acm search <từ khoá> [--provider p] [--cwd dir] [--limit n]
  acm sessions [--provider p] [--cwd dir] [--limit n]
  acm show <id> [--last n]

Chuyển sang máy khác (không mang theo đăng nhập)
  acm export [file] [--native] [--overwrite]   xuất chat, nhóm dự án, đính kèm ra .acm.tar.gz
                                           --native: kèm lịch sử gốc Claude/Codex/Gemini (có thể vài GB)
  acm import <file> [--inspect] [--map "D:\\Code=E:\\Work"] [--no-native]
                                           nhập vào máy này: gộp, không ghi đè; --map đổi đường dẫn dự án

MCP & Chrome
  acm mcp list | sync | remove <tên>
  acm mcp add <tên> --command <lệnh> [--args "a b c"] [--targets claude,codex,gemini]
  acm mcp add <tên> --url <https://...> [--targets ...]
  acm mcp preset chrome|playwright|codex-agent|claude-agent|desktop|desktop-view
  acm library [scan]           skill + MCP đã cài ở Claude/Codex: cái nào dùng chung được, cái nào cần cài lại
  acm library apply            dùng chung ngay cho mọi tài khoản cả hai nền tảng (không cài lại gì)
  acm library undo             gỡ những gì acm đã chia sẻ (không đụng bản gốc)
  acm library auto on|off      tự chia sẻ khi init, thêm tài khoản, mở app (mặc định: on)
  acm chrome                               mở Chrome có cổng debug cho MCP điều khiển
`;

function parse(argv) {
  const pos = [];
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--') { rest.push(...argv.slice(i + 1)); break; }
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split(/=(.*)/s, 2);
      if (v !== undefined) flags[k] = v;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) flags[k] = argv[++i];
      else flags[k] = true;
    } else if (a === '-m' && argv[i + 1] !== undefined) {
      flags.message = argv[++i];
    } else {
      pos.push(a);
    }
  }
  return { pos, flags, rest };
}

function parseValue(v) {
  if (v === undefined) return undefined;
  try { return JSON.parse(v); } catch { return v; }
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  let cur = obj;
  for (const k of keys.slice(0, -1)) cur = (cur[k] ??= {});
  if (value === null) delete cur[keys.at(-1)];
  else cur[keys.at(-1)] = value;
}

function getPath(obj, path) {
  return path ? path.split('.').reduce((o, k) => o?.[k], obj) : obj;
}

const log = (s) => console.log(s);

async function cmdProfile(pos, flags) {
  const cfg = requireConfig();
  const [sub, name, ...kv] = pos;
  switch (sub) {
    case undefined:
    case 'list': {
      const st = loadState();
      const rows = listProfiles(cfg).map((p) => [
        p.name, kindLabel(p), p.base ? 'gốc' : '', p.enabled === false ? c.dim('tắt') : 'bật', p.priority ?? '',
        p.model ?? '', p.effort ?? '', unavailableReason(cfg, st, p) ?? c.green('sẵn sàng'), p.home,
      ]);
      log(table(rows, ['tên', 'nền tảng', '', 'pool', 'ưu tiên', 'model', 'effort', 'trạng thái', 'thư mục']));
      return 0;
    }
    case 'add': {
      if (!name || !flags.provider) throw new Error('Dùng: acm profile add <tên> --provider claude|codex|gemini|agy|zcli|glm|deepseek|custom');
      const kind = agentKind(flags.provider);
      const effort = flags.effort ? normalizeEffort(kind.provider, flags.effort) : undefined;
      const p = await addProfileWithCli(cfg, { name, kind: flags.provider, model: flags.model, effort, priority: flags.priority ? Number(flags.priority) : undefined, apiKey: flags.key, baseUrl: flags['base-url'] }, { log });
      log(`Đã tạo ${p.name} (${p.home}), lịch sử dùng chung đã được link.`);
      const lib = autoLibrary(requireConfig(), { log: () => {} });
      if (lib) log(`Skill và MCP sẵn có đã dùng được cho ${p.name}.${lib.warnings.length ? ` ${lib.warnings.length} mục cần xem: acm library` : ''}`);
      if (kind.backend) {
        log(flags.key ? `Đã lưu API key cho ${name}.` : `Tiếp theo: acm profile key ${name} <api key>${BACKENDS[kind.backend].keyUrl ? ` (lấy ở ${BACKENDS[kind.backend].keyUrl})` : ''}`);
        return 0;
      }
      if (flags.key) { log(`Đã lưu API key cho ${name}.`); return 0; }
      if (p.provider === 'gemini') {
        log(`Tiếp theo: acm profile key ${name} <api key> (lấy ở https://aistudio.google.com/apikey). Gemini CLI chỉ chạy bằng API key; tài khoản Google cá nhân dùng loại agy (Antigravity).`);
        return 0;
      }
      if (flags.login) return cmdLogin([name]);
      log(`Tiếp theo: acm login ${name}`);
      return 0;
    }
    case 'key': {
      const [key] = kv;
      if (!name || !key) throw new Error('Dùng: acm profile key <tên> <api key>');
      await saveApiKey(getProfile(cfg, name), key, cfg);
      const st = loadState();
      resetProfiles(st, [name]);
      saveState(st);
      log(`Đã lưu API key cho ${name}.`);
      return 0;
    }
    case 'link': {
      const names = flags.all || name === '--all' || !name ? listProfiles(cfg).map((p) => p.name) : [name];
      for (const n of names) {
        const r = linkProfile(cfg, n, { log });
        log(`${n}: ${r.note ?? `${r.linked} link mới`}`);
      }
      return 0;
    }
    case 'remove': {
      const home = removeProfile(cfg, name);
      log(`Đã gỡ ${name} khỏi acm. Lịch sử chung giữ nguyên. Thư mục đăng nhập còn ở ${home} (tự xoá nếu muốn).`);
      return 0;
    }
    case 'rename': {
      const [to] = kv;
      if (!name || !to) throw new Error('Dùng: acm profile rename <tên cũ> <tên mới>');
      const r = renameProfile(cfg, name, to);
      log(`Đã đổi ${name} → ${r.name}${r.chats ? ` (cập nhật ${r.chats} chat)` : ''}. Thư mục đăng nhập giữ nguyên.`);
      return 0;
    }
    case 'enable':
    case 'disable':
      getProfile(cfg, name);
      cfg.profiles[name].enabled = sub === 'enable';
      saveConfig(cfg);
      log(`${name}: ${sub === 'enable' ? 'bật' : 'tắt'} trong pool`);
      return 0;
    case 'set': {
      const p = getProfile(cfg, name);
      for (const pair of kv) {
        const [k, v] = pair.split(/=(.*)/s, 2);
        if (!['model', 'effort', 'priority', 'enabled', 'extraArgs', 'permissionMode', 'sandbox'].includes(k)) throw new Error(`Không đặt được "${k}"`);
        let value = v === '' || v === 'default' ? null : parseValue(v);
        if (k === 'effort' && value) value = normalizeEffort(p.provider, value);
        if (k === 'model' && value !== null) value = String(value);
        if (value === null) delete cfg.profiles[name][k];
        else cfg.profiles[name][k] = value;
      }
      saveConfig(cfg);
      log(JSON.stringify(cfg.profiles[name], null, 2));
      return 0;
    }
    default:
      throw new Error(`Không có lệnh profile ${sub}`);
  }
}

async function cmdLogin([name], flags = {}) {
  const cfg = requireConfig();
  const p = getProfile(cfg, name);
  const desc = provider(p.provider);
  if (p.backend) throw new Error(`${name} (${kindLabel(p)}) đăng nhập bằng API key: acm profile key ${name} <api key>`);
  log(c.bold(`Đăng nhập ${desc.label} cho tài khoản "${name}"`));
  log(c.dim(desc.loginHint));
  let bin = cfg.providers[p.provider]?.bin || desc.bin;
  if (!cliFound(bin) && canAutoInstall(p.provider)) {
    // Missing CLI that acm can install (npm / winget): do it here (output shows in this window), then sign in.
    try {
      bin = await installCli(p.provider, { log: (m) => log(c.dim(m)) });
      if (bin !== desc.bin) {
        // installed outside PATH: remember where, so chats find it too
        cfg.providers[p.provider] = { ...(cfg.providers[p.provider] ?? {}), bin };
        saveConfig(cfg);
      }
      log(c.green(`✓ Đã cài ${desc.label}`));
    } catch (error) {
      log(c.red(`✗ ${error.message}`));
      if (flags.pause) await waitEnter();
      return 1;
    }
  }
  if (p.provider === 'gemini') {
    // Google no longer serves personal sign-ins to Gemini CLI: it runs on the account's API key only.
    if (!readApiKey(p)) {
      log(c.red(`✗ ${name} chưa có API key. Lấy key ở https://aistudio.google.com/apikey rồi chạy: acm profile key ${name} <api key>. Tài khoản Google cá nhân: thêm tài khoản loại Antigravity.`));
      if (flags.pause) await waitEnter();
      return 1;
    }
    useGeminiKeyAuth(p);
    log(c.green(`✓ ${name} sẵn sàng (chạy bằng API key)`));
    if (flags.pause) await waitEnter();
    return 0;
  }
  // The CLIs sign in through the browser: claude auth login / codex login (local callback).
  // agy login opens Google's sign-in in the browser and keeps the token in the OS keyring.
  // ZCode's CLI opens Z.ai's sign-in (--bigmodel: BigModel, mainland China) and shares it with the app.
  const args = p.provider === 'codex' ? ['login', ...(flags['device-auth'] ? ['--device-auth'] : [])]
    : p.provider === 'agy' ? ['login']
      : p.provider === 'zcli' ? ['login', flags.bigmodel ? 'bigmodel' : 'zai'] : ['auth', 'login'];
  const code = await runInteractive(bin, args, { env: profileEnv(p) });
  forgetAgyStatus();
  const st = loadState();
  resetProfiles(st, [name]);
  saveState(st);
  try { prepareProfile(cfg, p); } catch { /* not logged in yet */ }
  const who = accountIdentity(p);
  if (code === 0) log(c.green(`✓ ${name} đã đăng nhập${who.email ? `: ${who.email}` : ''}`));
  else log(c.red(`✗ Đăng nhập chưa xong (mã ${code}).`));
  if (flags.pause) await waitEnter();
  return code;
}

function cliFound(bin) {
  try { resolveBin(bin); return true; } catch { return false; }
}

async function waitEnter() {
  log(c.dim('Nhấn Enter để đóng cửa sổ này.'));
  await new Promise((ok) => { process.stdin.resume(); process.stdin.once('data', ok); setTimeout(ok, 120_000).unref(); });
  process.stdin.pause();
}

async function cmdQuota(flags) {
  const cfg = requireConfig();
  const st = loadState();
  await refreshQuotas(cfg, st);
  saveState(st);
  if (flags.json) {
    log(JSON.stringify(st.profiles, null, 2));
    return 0;
  }
  const rows = [];
  for (const p of poolProfiles(cfg)) {
    const ps = st.profiles[p.name] ?? {};
    const q = ps.quota;
    const why = unavailableReason(cfg, st, p);
    if (q?.error) {
      rows.push([p.name, p.provider, q.plan ?? '', '', `Không lấy được quota · ${q.errorKind === 'rate' ? '' : 'thử lại sau · '}${c.dim(q.error.slice(0, 60))}`, why ? c.yellow(why) : c.green('sẵn sàng')]);
      continue;
    }
    const ws = q?.windows?.length ? q.windows : [{ name: '' }];
    ws.forEach((w, i) => rows.push([
      i === 0 ? p.name : '', i === 0 ? p.provider : '', i === 0 ? (q?.plan ?? '') : '',
      w.name, leftLine(w, q, fmtTime),
      i === 0 ? (why ? c.yellow(why) : c.green('sẵn sàng')) : '',
    ]));
  }
  log(table(rows, ['tài khoản', 'nền tảng', 'gói', 'hạn mức', 'còn lại', 'trạng thái']));
  return 0;
}

async function cmdPool(flags) {
  const cfg = requireConfig();
  if (flags.order) cfg.pool.order = String(flags.order).split(',').map((s) => s.trim()).filter(Boolean);
  if (flags.strategy) {
    if (!['priority', 'least-used', 'reset-soon'].includes(flags.strategy)) throw new Error('strategy: priority | least-used | reset-soon');
    cfg.pool.strategy = flags.strategy;
  }
  if (flags.cross) cfg.pool.crossProvider = flags.cross === 'on' || flags.cross === 'true';
  if (flags['switch-at']) cfg.pool.switchAtPercent = Number(flags['switch-at']);
  if (flags['same-first']) cfg.pool.preferSameProvider = flags['same-first'] === 'on' || flags['same-first'] === 'true';
  saveConfig(cfg);
  log(JSON.stringify(cfg.pool, null, 2));
  log(c.dim(`Thứ tự thử: ${poolProfiles(cfg).map((p) => p.name).join(' → ')}`));
  return 0;
}

async function cmdIndex(flags) {
  const cfg = requireConfig();
  const db = openHubIndex(cfg);
  try {
    let last = 0;
    const stats = await indexAll(db, cfg.hub, {
      provider: flags.provider,
      external: externalConfig(),
      limit: flags.limit ? Number(flags.limit) : Infinity,
      onProgress: (i, n) => {
        if (process.stdout.isTTY && Date.now() - last > 250) {
          last = Date.now();
          process.stdout.write(`\r  ${i}/${n} phiên…`);
        }
      },
    });
    if (process.stdout.isTTY) process.stdout.write('\r');
    log(`Đã xử lý ${stats.total} phiên: ${stats.indexed} mới/đổi (${stats.messages} tin nhắn), ${stats.skipped} không đổi, ${stats.failed} lỗi${stats.pending ? `, ${stats.pending} chờ mở Antigravity để đọc` : ''}.`);
    for (const r of indexStats(db)) log(`  ${r.provider}: ${r.sessions} phiên, ${r.messages ?? 0} tin nhắn`);
  } finally {
    db.close();
  }
  return 0;
}

function needIndex(cfg) {
  if (!existsSync(indexPath(cfg))) throw new Error('Chưa có chỉ mục. Chạy: acm index');
}

async function cmdSearch(pos, flags) {
  const cfg = requireConfig();
  needIndex(cfg);
  const db = openHubIndex(cfg);
  try {
    const rows = searchMessages(db, pos.join(' '), { provider: flags.provider, cwd: flags.cwd ? resolve(flags.cwd) : undefined, limit: Number(flags.limit ?? 20) });
    for (const r of rows) {
      log(`${c.cyan(r.id)} ${c.dim(`${r.provider} · ${r.ts?.slice(0, 10) ?? ''} · ${r.cwd ?? ''}`)}\n  ${c.bold((r.title ?? '').slice(0, 70))}\n  ${r.role === 'user' ? 'Bạn' : 'AI'}: ${r.snip}`);
    }
    if (!rows.length) log('Không thấy.');
    else log(c.dim('\nTiếp tục một phiên: acm chat --resume <id>'));
  } finally {
    db.close();
  }
  return 0;
}

async function cmdSessions(flags) {
  const cfg = requireConfig();
  needIndex(cfg);
  const db = openHubIndex(cfg);
  try {
    const rows = recentSessions(db, { provider: flags.provider, cwd: flags.cwd ? resolve(flags.cwd) : undefined, limit: Number(flags.limit ?? 20) })
      .map((r) => [r.id.slice(0, 13), r.provider, r.last_ts?.slice(0, 16).replace('T', ' ') ?? '', r.n_msgs, (r.title ?? '').slice(0, 50), r.cwd ?? '']);
    log(table(rows, ['id', 'nền tảng', 'cuối', 'tin', 'tiêu đề', 'thư mục']));
  } finally {
    db.close();
  }
  return 0;
}

async function cmdShow([id], flags) {
  const cfg = requireConfig();
  if (!id) throw new Error('Dùng: acm show <id>');
  const found = locateTranscript(cfg, id);
  if (!found) throw new Error(`Không tìm thấy phiên ${id}`);
  const t = await readTranscript(found.provider, found.file);
  log(c.bold(`${t.title ?? t.id}`) + c.dim(` · ${found.provider} · ${t.cwd ?? ''}\n${found.file}`));
  for (const m of t.messages.slice(-Number(flags.last ?? 20))) {
    log(`\n${m.role === 'user' ? c.bold('Bạn') : c.magenta('AI')} ${c.dim(m.ts?.slice(0, 16) ?? '')}\n${m.text}`);
  }
  return 0;
}

async function cmdMcp(pos, flags) {
  const cfg = requireConfig();
  const [sub, name] = pos;
  const targets = flags.targets ? String(flags.targets).split(',') : undefined;
  switch (sub) {
    case undefined:
    case 'list': {
      const rows = Object.entries(cfg.mcp.servers).map(([n, s]) => [n, (s.targets ?? []).join(','), s.enabled === false ? 'tắt' : 'bật', s.url ?? [s.command, ...(s.args ?? [])].join(' ')]);
      log(rows.length ? table(rows, ['tên', 'cho', '', 'lệnh']) : 'Chưa có MCP nào do acm quản lý. Thử: acm mcp preset chrome');
      log(c.dim('MCP sẵn có của tài khoản Claude/Codex gốc cũng tự được chép sang các tài khoản khác.'));
      return 0;
    }
    case 'add': {
      if (!name) throw new Error('Dùng: acm mcp add <tên> --command ... | --url ...');
      const args = flags.args ? String(flags.args).match(/"[^"]*"|\S+/g).map((a) => a.replace(/^"|"$/g, '')) : [];
      addServer(cfg, { name, ...(flags.url ? { url: flags.url } : { command: flags.command, args }), ...(targets ? { targets } : {}) });
      break;
    }
    case 'preset': {
      const probe = { ...presetServer(name, cfg), ...(targets ? { targets } : {}) };
      let confirm = null;
      if (isDesktopDef(probe)) {
        // asked here as in Settings; where nobody can answer, --yes says that it was asked
        confirm = desktopConfirm(probe);
        const question = `${desktopQuestion(confirm)}?`;
        if (!flags.yes) {
          if (!process.stdin.isTTY) throw new Error(`${question} Chạy lại với --yes để xác nhận.`);
          const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
          const said = (await rl.question(`${question} Áp cho mọi tài khoản ${probe.targets.join(', ')}. [y/N] `)).trim().toLowerCase();
          rl.close();
          if (!['y', 'yes', 'c', 'có', 'co'].includes(said)) { log('Không thêm.'); return 0; }
        }
      }
      const s = addPreset(cfg, name, { confirm, targets });
      log(`Đã thêm ${s.name}.`);
      if (s.name.startsWith('chrome') || s.name.startsWith('playwright')) log(c.dim('Mở Chrome cho nó điều khiển: acm chrome'));
      break;
    }
    case 'remove':
      removeServer(cfg, name);
      break;
    case 'sync':
      break;
    default:
      throw new Error(`Không có lệnh mcp ${sub}`);
  }
  const res = syncAll(requireConfig());
  for (const [p, r] of Object.entries(res)) {
    const msg = r.error ? c.red(r.error) : r.skipped && typeof r.skipped === 'string' ? c.dim(r.skipped) : (r.changed?.length ? r.changed.join(' ') : c.dim('không đổi'));
    log(`  ${p}: ${msg}`);
  }
  return 0;
}

async function cmdLibrary(pos) {
  const cfg = requireConfig();
  const [sub = 'scan', arg] = pos;
  if (sub === 'auto') {
    const on = setLibraryAuto(cfg, arg !== 'off');
    log(`Tự chia sẻ skill/MCP khi setup: ${on ? 'bật' : 'tắt'}`);
    return 0;
  }
  if (sub === 'undo') {
    const r = undoLibrary(cfg);
    log(`Đã gỡ ${r.skills} liên kết skill và ${r.mcp} MCP do acm chia sẻ. Bản gốc không bị đụng.`);
    return 0;
  }
  if (sub === 'apply') {
    const r = applyLibrary(cfg, { log });
    log(`Đã chia sẻ ${r.skills.length} skill, ${r.mcp.length} MCP.${r.failed.length ? ` Lỗi: ${r.failed.join('; ')}` : ''}`);
    for (const line of formatWarnings(r.warnings)) log(c.yellow(line));
    return r.failed.length ? 1 : 0;
  }
  if (sub !== 'scan') throw new Error(`Không có lệnh library ${sub}`);
  const r = scanLibrary(cfg);
  const mark = (on) => (on ? c.green('✓') : c.dim('·'));
  log(c.bold(`Skill (${r.skills.length})`));
  log(table(r.skills.map((i) => [i.name, mark(i.platforms.claude), mark(i.platforms.codex), i.canShare ? c.cyan(`→ ${i.missing.join(',')}`) : '', i.problems.map((p) => p.level).join(',')]), ['tên', 'claude', 'codex', 'chia sẻ', 'lưu ý']));
  log(c.bold(`\nMCP (${r.mcp.length})`));
  log(table(r.mcp.map((i) => [i.name, i.summary, mark(i.platforms.claude), mark(i.platforms.codex), i.canShare ? c.cyan(`→ ${i.missing.join(',')}`) : '', i.problems.map((p) => p.level).join(',')]), ['tên', 'chạy', 'claude', 'codex', 'chia sẻ', 'lưu ý']));
  const warn = [...r.skills.map((i) => ({ ...i, type: 'skill' })), ...r.mcp.map((i) => ({ ...i, type: 'mcp' }))]
    .map((i) => ({ name: i.name, type: i.type, problems: i.problems.filter((p) => p.level !== 'info') })).filter((w) => w.problems.length);
  if (warn.length) { log(''); for (const line of formatWarnings(warn)) log(c.yellow(line)); }
  log(c.dim(`\n${r.counts.toShare} mục có thể dùng chung. Chạy: acm library apply`));
  return 0;
}

const mb = (n) => `${(n / 1024 / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`;

function progressLine(label) {
  let last = 0;
  return (p) => {
    const now = Date.now();
    if (now - last < 500 && p.bytes < p.totalBytes) return;
    last = now;
    const pct = p.totalBytes ? Math.floor((p.bytes / p.totalBytes) * 100) : 100;
    process.stdout.write(`\r${label} ${pct}% · ${p.files}/${p.totalFiles} file · ${mb(p.bytes)}/${mb(p.totalBytes)}   `);
  };
}

async function cmdExport(pos, flags) {
  const cfg = requireConfig();
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const out = pos[0] ?? resolve(`acm-export-${stamp}${PACK_EXT}`);
  const r = await exportPack(cfg, out, { native: Boolean(flags.native), overwrite: Boolean(flags.overwrite), onProgress: progressLine('Đang xuất') });
  const k = r.manifest.counts;
  log(`\nĐã xuất: ${r.file} (${mb(r.size)})`);
  log(`  ${k.chats} chat, ${k.attachments} tệp đính kèm, ${k.trash} chat đã xoá${r.manifest.native ? `, ${k.claude} phiên Claude, ${k.codex} phiên Codex` : ' (không kèm lịch sử gốc: thêm --native)'}`);
  log(c.dim('Không chứa thông tin đăng nhập. Trên máy mới: acm import <file>'));
  return 0;
}

function parseMap(text) {
  return String(text ?? '').split(';').map((pair) => pair.split('=')).filter((x) => x.length === 2 && x[0].trim() && x[1].trim()).map(([from, to]) => ({ from: from.trim(), to: to.trim() }));
}

async function cmdImport(pos, flags) {
  if (!pos[0]) throw new Error('Thiếu file. Dùng: acm import <file .acm.tar.gz>');
  const cfg = loadConfigOrInit();
  const man = await inspectPack(pos[0]);
  const map = flags.map ? parseMap(flags.map) : suggestMap(man);
  if (flags.inspect) {
    const k = man.counts ?? {};
    log(`File xuất lúc ${man.createdAt} (${man.source?.platform ?? '?'}): ${k.chats} chat, ${k.attachments} tệp đính kèm${man.native ? `, ${k.claude} phiên Claude, ${k.codex} phiên Codex` : ''}`);
    log(`Tài khoản: ${(man.profiles ?? []).map((p) => `${p.name} (${p.provider})`).join(', ') || 'không có'}`);
    log('Thư mục gốc của các dự án (đổi bằng --map "cũ=mới;..."):');
    for (const r of suggestMap(man)) log(`  ${r.from}${r.to !== r.from ? ` -> ${r.to}` : ''}  (${r.folders} thư mục)`);
    return 0;
  }
  const r = await importPack(cfg, man.file, { map, native: !flags['no-native'], onProgress: progressLine('Đang nhập') });
  log('\nĐã nhập xong.');
  log(`  Chat: ${r.chats.added} mới, ${r.chats.updated} được nối thêm, ${r.chats.same} đã có, ${r.chats.both} giữ cả hai bản`);
  for (const t of r.twins) log(`  Khác nội dung với chat ${t.of} nên thành chat riêng: ${t.id}${t.title ? ` "${t.title} (2)"` : ''}`);
  if (r.chats.incomplete) log(c.yellow(`  ${r.chats.incomplete} chat trong gói bị thiếu nội dung nên không nhận. Hãy xuất lại từ máy cũ.`));
  if (r.chats.tamed) log(`  ${r.chats.tamed} chat có quyền riêng hoặc lịch hẹn ở máy cũ. Hãy chọn lại quyền và bật lại lịch trên máy này nếu cần.`);
  if (r.skipped) log(c.dim(`  ${r.skipped} tệp trong gói không được nhận`));
  log(`  Dự án: ${r.projects.added} nhóm mới, ${r.projects.merged} nhóm gộp · Đính kèm: ${r.attachments.added} mới`);
  if (r.native.imported) log(`  Lịch sử gốc: ${r.native.added} mới, ${r.native.updated} cập nhật, ${r.native.same} trùng, ${r.native.keptAside} để riêng`);
  if (r.profiles.created.length) log(`  Tài khoản mới (cần đăng nhập): ${r.profiles.created.join(', ')}. Chạy: acm login <tên>`);
  for (const [from, to] of Object.entries(r.profiles.mapped)) log(`  Tài khoản ${from} của máy cũ -> ${to} trên máy này`);
  if (r.conflictsDir) log(c.yellow(`  Tệp trùng tên nhưng khác nội dung được cất ở: ${r.conflictsDir}`));
  log(c.dim('Chạy acm index (hoặc mở app) để nạp lại chỉ mục tìm kiếm.'));
  return 0;
}

function loadConfigOrInit() {
  try { return requireConfig(); } catch { return initAcm({ log }); }
}

async function main(argv) {
  const [cmd, ...tail] = argv;
  const { pos, flags, rest } = parse(tail);
  switch (cmd) {
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      log(USAGE);
      return 0;
    case 'init': {
      const cfg = initAcm({ hub: flags.hub, adopt: !flags['no-adopt'], log });
      const lib = autoLibrary(cfg, { log });
      if (lib) {
        log(`Kho skill/MCP: chia sẻ ${lib.skills.length} skill, ${lib.mcp.length} MCP sang nền tảng còn thiếu.`);
        for (const line of formatWarnings(lib.warnings)) log(c.yellow(line));
      }
      log(`\nCấu hình: ${configFile()}\nThư mục chung (mọi agent): ${cfg.hub}`);
      log(c.dim('Tiếp theo: acm profile add claude-2 --provider claude --login'));
      return 0;
    }
    case 'profile':
      return cmdProfile(pos, flags);
    case 'login':
      return cmdLogin(pos, flags);
    case 'doctor': {
      const cfg = requireConfig();
      const { ok, problems } = doctor(cfg);
      for (const s of ok) log(c.green(`✓ ${s}`));
      for (const s of problems) log(c.yellow(`! ${s}`));
      return problems.length ? 1 : 0;
    }
    case 'claims': {
      const cfg = requireConfig();
      const all = pos[0] ? [loadChat(cfg, pos[0])] : listChats(cfg);
      let n = 0;
      let bad = 0;
      for (const chat of all) {
        const r = verifyLog(cfg, chat);
        if (r.ok && !r.n && !r.torn) continue;
        n += 1;
        if (r.ok) {
          log(c.green(`✓ ${chat.id}  ${r.n} bản ghi, chuỗi còn nguyên  ${chat.title ?? ''}`));
          for (const k of Object.keys(LOG_NOTES)) if (r[k]) log(c.yellow(`  ${LOG_NOTES[k]}`));
        }
        else { bad += 1; log(c.red(`✗ ${chat.id}  ${LOG_WHYS[r.why]}${r.line ? ` (dòng ${r.line})` : ''}  ${chat.title ?? ''}`)); }
      }
      if (!n) log('Chưa có nhật ký đối chiếu nào.');
      return bad ? 1 : 0;
    }
    case 'chat':
      return runChat({ chatId: flags.chat, profileName: flags.profile, cwd: flags.cwd, resumeId: flags.resume, once: flags.message });
    case 'ask': {
      const message = flags.message ?? pos.join(' ');
      if (!message) throw new Error('Dùng: acm ask "tin nhắn"');
      return runChat({ chatId: flags.chat, profileName: flags.profile, cwd: flags.cwd, resumeId: flags.resume, once: message });
    }
    case 'run': {
      const cfg = requireConfig();
      const p = getProfile(cfg, pos[0]);
      prepareProfile(cfg, p);
      const bin = cfg.providers[p.provider]?.bin || provider(p.provider).bin;
      return runInteractive(bin, [...pos.slice(1), ...rest], { env: profileEnv(p), cwd: process.cwd() });
    }
    case 'quota':
      return cmdQuota(flags);
    case 'reset': {
      const cfg = requireConfig();
      const st = loadState();
      const names = flags.all || !pos[0] ? listProfiles(cfg).map((p) => p.name) : pos;
      for (const n of names) getProfile(cfg, n);
      resetProfiles(st, names);
      saveState(st);
      log(`Đã reset: ${names.join(', ')}`);
      return 0;
    }
    case 'pool':
      return cmdPool(flags);
    case 'config': {
      const cfg = requireConfig();
      if (pos[0] === 'set') {
        if (!pos[1]) throw new Error('Dùng: acm config set <khoá> <giá trị>');
        setPath(cfg, pos[1], parseValue(pos[2]));
        saveConfig(cfg);
      }
      log(JSON.stringify(getPath(cfg, pos[0] === 'get' || pos[0] === 'set' ? pos[1] : pos[0]), null, 2));
      return 0;
    }
    case 'fix-costs': {
      const r = fixClaudeCosts(requireConfig(), { dryRun: Boolean(flags['dry-run']) });
      console.log(`${flags['dry-run'] ? '(chạy thử) ' : ''}${r.turns} lượt Claude ở ${r.files} chat: $${r.before.toFixed(2)} → $${r.after.toFixed(2)}${r.backup ? `\nbản sao lưu: ${r.backup}` : ''}`);
      return 0;
    }
    case 'index':
      return cmdIndex(flags);
    case 'export':
      return cmdExport(pos, flags);
    case 'import':
      return cmdImport(pos, flags);
    case 'search':
      return cmdSearch(pos, flags);
    case 'sessions':
      return cmdSessions(flags);
    case 'show':
      return cmdShow(pos, flags);
    case 'library':
      return cmdLibrary(pos, flags);
    case 'mcp':
      return cmdMcp(pos, flags);
    case 'app': {
      const r = await runApp({ port: flags.port ? Number(flags.port) : undefined, window: !flags['no-window'] });
      if (r.reused) { log(`acm app đang chạy sẵn, đã mở cửa sổ: ${r.url}`); return 0; }
      return new Promise(() => {});
    }
    case 'install-app': {
      log('Tạo shortcut "acm" (Start Menu + Desktop)…');
      await installApp({ desktop: !flags['no-desktop'] });
      log('Xong. Mở "acm" từ Start Menu hoặc Desktop.');
      return 0;
    }
    case 'ui': {
      requireConfig();
      const r = await openBackend({ port: flags.port ? Number(flags.port) : 4317 });
      if (r.other) {
        const there = `http://127.0.0.1:${r.other}/`;
        log(`ACVX đang chạy sẵn trên dữ liệu này, không mở thêm: ${there}`);
        if (!flags['no-open']) openBrowser(there);
        return 0;
      }
      const { url } = r;
      log(`acm ui đang chạy: ${url}`);
      log(c.dim('Chỉ nghe trên 127.0.0.1. Ctrl+C để tắt.'));
      if (!flags['no-open']) openBrowser(url);
      return new Promise(() => {});
    }
    case 'chrome': {
      const cfg = requireConfig();
      if (flags.port) { cfg.chrome.port = Number(flags.port); saveConfig(cfg); }
      const r = await startChrome(cfg);
      log(r.already ? `Chrome đã mở sẵn với cổng ${r.port} (${r.browser})` : `Đã mở Chrome cổng ${r.port}${r.browser ? ` (${r.browser})` : ''}. Hồ sơ riêng: ${r.userDataDir}`);
      if (r.warning) log(c.yellow(r.warning));
      if (!cfg.mcp.servers['chrome-devtools'] && !cfg.mcp.servers['playwright-cdp']) log(c.dim('Cho agent điều khiển: acm mcp preset chrome'));
      return 0;
    }
    default:
      log(`Không có lệnh "${cmd}".\n`);
      log(USAGE);
      return 1;
  }
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  } catch {
    // no browser launcher: the URL is printed above
  }
}

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code ?? 0; },
  (error) => {
    console.error(c.red(`✗ ${error.message}`));
    if (process.env.ACM_DEBUG) console.error(error.stack);
    process.exitCode = 1;
  },
);
