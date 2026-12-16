// ZCode's agent CLI (resources/glm/zcode.cjs inside the ZCode app): how acm runs it and how it
// tells whether the computer is signed in to Z.ai. The sign-in is shared with the ZCode app.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { findZcodeApp } from './spawnx.mjs';

/** Where the app and the CLI keep their shared state (sign-in, provider config): ~/.zcode/v2. */
export function zcodeStateDir(env = process.env) {
  return join(resolve(env.ACM_ZCODE_HOME || join(homedir(), '.zcode')), 'v2');
}

// One key per sign-in region; values are encrypted by the OS and never read here.
const TOKEN_KEYS = ['oauth:zai:access_token', 'oauth:zai_cn:access_token', 'oauth:bigmodel:access_token'];

/**
 * { loggedIn, region } from the key names in ~/.zcode/v2/credentials.json. A missing or unreadable
 * file means signed out. Whether the plan is still active is only known when a turn runs.
 */
export function zcliStatus(env = process.env) {
  const file = join(zcodeStateDir(env), 'credentials.json');
  let keys = [];
  try {
    const json = JSON.parse(readFileSync(file, 'utf8'));
    keys = json && typeof json === 'object' ? Object.keys(json).filter((k) => TOKEN_KEYS.includes(k) && json[k]) : [];
  } catch { /* signed out */ }
  const region = keys.includes('oauth:zai:access_token') ? 'Z.ai' : keys.includes('oauth:zai_cn:access_token') ? 'Z.ai (CN)' : keys.length ? 'BigModel' : null;
  return { loggedIn: keys.length > 0, region };
}

/**
 * Env the CLI needs when started from outside the app: Node mode for the Electron binary, and the
 * provider catalogue the app ships (the CLI looks for it next to itself and does not find it).
 */
export function zcliEnv(env = process.env) {
  const app = findZcodeApp(env);
  const out = { ELECTRON_RUN_AS_NODE: '1' };
  const catalogue = app && join(app.resources, 'config', 'provider', 'zcode-builtin.json');
  if (catalogue && existsSync(catalogue) && !env.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE) out.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE = catalogue;
  return out;
}

/**
 * ZCode's answer when the account has no model to run: signed out, or the plan ended. Turned into
 * a message the user can act on.
 */
export function explainZcliError(text) {
  const t = String(text ?? '');
  if (/select a model before sending/i.test(t)) return `${t.trim()}\nZCode không có model nào dùng được: gói GLM Coding Plan đã hết hạn hoặc chưa đăng nhập Z.ai. Gia hạn gói, hoặc đăng nhập lại tài khoản ZCode.`;
  if (/ZCode Built-in Provider Config/i.test(t)) return `${t.trim()}\nThiếu cấu hình đi kèm ứng dụng ZCode: cài lại hoặc cập nhật ZCode.`;
  return t;
}
