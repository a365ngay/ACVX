/*
 * Which agents can be added, whether their CLI is on this computer, and the window you sign in with.
 */
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { forgetAgyStatus } from '../agy.mjs';
import { canAutoInstall } from '../cli-install.mjs';
import { loadConfig } from '../config.mjs';
import { validProfileName } from '../profiles.mjs';
import { BACKENDS, PROVIDERS } from '../providers.mjs';
import { resolveBin } from '../spawnx.mjs';
import { HttpError } from './http.mjs';

const ACM_BIN = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'acm.mjs');

/**
 * Sign-in runs in its own console window (the CLIs open the browser and may ask to paste a code),
 * through "start /wait" so the server learns when it finished.
 */
export function defaultSpawnLogin(name, env, onExit) {
  if (!validProfileName(name)) throw new Error('Tên tài khoản không hợp lệ');
  const cmd = process.platform === 'win32'
    ? spawn('cmd.exe', ['/d', '/s', '/c', `start "acm login ${name}" /wait "${process.execPath}" "${ACM_BIN}" login ${name} --pause`], { env, windowsVerbatimArguments: true, stdio: 'ignore' })
    : spawn(process.execPath, [ACM_BIN, 'login', name], { env, stdio: 'inherit' });
  cmd.on('exit', onExit);
  cmd.on('error', onExit);
}

export function createLogins({ env, spawnLogin, updating = () => null }) {
  const logins = new Map(); // profile name -> started at
  /** What can be added as an account, and how each signs in (overview.kinds). */
  function agentKinds(c) {
    const cli = (id) => installed(c.providers[id]?.bin || PROVIDERS[id].bin);
    return [
      { id: 'claude', label: 'Claude', provider: 'claude', auth: 'login', installed: cli('claude'), autoInstall: canAutoInstall('claude', env) },
      { id: 'codex', label: 'Codex', provider: 'codex', auth: 'login', installed: cli('codex'), autoInstall: canAutoInstall('codex', env) },
      { id: 'gemini', label: 'Gemini', provider: 'gemini', auth: 'key', installed: cli('gemini'), install: 'npm install -g @google/gemini-cli', autoInstall: canAutoInstall('gemini', env), keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'Gemini CLI chỉ chạy bằng API key từ Google AI Studio (Google đã ngừng cho tài khoản Google cá nhân). Tài khoản Google cá nhân: chọn loại Antigravity.' },
      { id: 'zcli', label: 'ZCode', provider: 'zcli', auth: 'login', single: true, installed: cli('zcli'), autoInstall: canAutoInstall('zcli', env), keyHint: 'Chạy agent của ứng dụng ZCode bằng đăng nhập Z.ai (gói GLM Coding Plan), không cần API key. Dùng chung đăng nhập với ứng dụng ZCode; máy này chỉ giữ một tài khoản ZCode.' },
      { id: 'agy', label: 'Antigravity', provider: 'agy', auth: 'login', single: true, installed: cli('agy'), install: 'winget install Google.AntigravityCLI', autoInstall: canAutoInstall('agy', env), keyHint: 'Antigravity CLI của Google, thay cho Gemini CLI: dùng được tài khoản Google cá nhân. Máy này chỉ giữ một tài khoản Antigravity.' },
      ...Object.values(BACKENDS).map((b) => ({
        id: b.id, label: b.short, title: b.label, provider: 'claude', backend: b.id, auth: 'key', installed: cli('claude'), autoInstall: canAutoInstall('claude', env),
        keyUrl: b.keyUrl, keyHint: b.keyHint, baseUrl: b.baseUrl, altBaseUrls: b.altBaseUrls, needsBaseUrl: !b.baseUrl, needsModel: !b.models.length,
      })),
    ];
  }

  // Is a CLI on PATH? Found is cached by resolveBin; not found is asked again at most every 20 s.
  const missingBins = new Map();
  function installed(bin) {
    const t = missingBins.get(bin);
    if (t && Date.now() - t < 20_000) return false;
    try { resolveBin(bin, env); missingBins.delete(bin); return true; } catch { missingBins.set(bin, Date.now()); return false; }
  }

  /** Throws 409 when the platform's CLI is missing, so a login window cannot open. */
  function checkLoginCli(providerId, c) {
    // (a login window given by the caller, as in tests, needs no CLI on this machine)
    if (spawnLogin !== defaultSpawnLogin || !PROVIDERS[providerId]) return;
    if (installed(c?.providers?.[providerId]?.bin || PROVIDERS[providerId].bin)) return;
    // the login window installs it first (npm / winget), then signs in
    if (canAutoInstall(providerId, env)) return;
    throw new HttpError(409, `Chưa cài ${PROVIDERS[providerId].label} trên máy này${providerId === 'gemini' ? ': chạy npm install -g @google/gemini-cli rồi thử lại' : providerId === 'zcli' ? ': cài ứng dụng ZCode từ z.ai rồi thử lại' : ''}`);
  }

  function startLogin(name) {
    const p = loadConfig(env)?.profiles?.[name];
    if (p?.backend) throw new HttpError(400, `${name} đăng nhập bằng API key: nhập key thay vì mở cửa sổ đăng nhập`);
    if (p) checkLoginCli(p.provider, loadConfig(env));
    if (logins.has(name)) return;
    logins.set(name, Date.now());
    const open = () => spawnLogin(name, env, () => { logins.delete(name); forgetAgyStatus(); });
    const wait = updating(); // its program is being replaced: the window opens right after
    if (wait) wait.then(open).catch(() => logins.delete(name)); else open();
  }

  return { agentKinds, logins, missingBins, startLogin };
}
