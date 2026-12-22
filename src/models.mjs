import { statSync } from 'node:fs';
import { join } from 'node:path';

import { newer, npmCopy } from './cli-update.mjs';
import { readJson } from './fsx.mjs';
import { claudeGlobalConfigFile, defaultProviderHome } from './paths.mjs';
import { BACKENDS, PROVIDERS, provider } from './providers.mjs';
import { agyModels } from './agy.mjs';

/*
 * Model lists for the pickers.
 * - Codex keeps the catalogue it fetched (with each model's reasoning levels) in
 *   <CODEX_HOME>/models_cache.json; read it from the base Codex account.
 * - Claude Code has no catalogue file: offer its aliases, the current model ids, and any extra
 *   options the CLI cached in .claude.json. Any other id can still be typed by hand.
 *   A model that needs a newer Claude Code than the one here is shown with `needs`, not offered.
 */

const CLAUDE_EFFORTS = provider('claude').efforts;
const CLAUDE_MODELS = [
  { id: 'opus', label: 'Opus (alias, bản mới nhất)' },
  { id: 'sonnet', label: 'Sonnet (alias, bản mới nhất)' },
  { id: 'haiku', label: 'Haiku (alias, bản mới nhất)' },
  { id: 'claude-fable-5-2', label: 'Fable 5.2' },
  { id: 'claude-opus-5-6', label: 'Opus 5.6', needs: '2.1.354' },
  { id: 'claude-sonnet-5-6', label: 'Sonnet 5.6', needs: '2.1.354' },
  { id: 'claude-opus-5-5', label: 'Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5' },
];

const memo = new Map();
function readCached(path) {
  let mtime = 0;
  try { mtime = statSync(path).mtimeMs; } catch { return null; }
  const hit = memo.get(path);
  if (hit && hit.mtime === mtime) return hit.value;
  const value = readJson(path, null);
  memo.set(path, { mtime, value });
  return value;
}

function baseHome(cfg, providerId, env) {
  const base = Object.entries(cfg?.profiles ?? {}).find(([, p]) => p.provider === providerId && p.base);
  return base ? { name: base[0], ...base[1] } : { provider: providerId, base: true, home: defaultProviderHome(providerId, env) };
}

export function codexModels(cfg, env = process.env) {
  const data = readCached(join(baseHome(cfg, 'codex', env).home, 'models_cache.json'));
  const list = Array.isArray(data?.models) ? data.models : [];
  return list
    .filter((m) => m?.slug && m.visibility !== 'hide')
    .map((m) => ({
      id: m.slug,
      label: m.display_name ?? m.slug,
      description: m.description ?? null,
      efforts: (m.supported_reasoning_levels ?? []).map((l) => l?.effort ?? l).filter((e) => typeof e === 'string'),
      defaultEffort: m.default_reasoning_level ?? null,
    }));
}

export function claudeModels(cfg, env = process.env) {
  const have = npmCopy('claude', cfg?.providers?.claude?.bin, env)?.version ?? null;
  const tooOld = (needs) => Boolean(needs && have && newer(needs, have));
  const out = CLAUDE_MODELS.map(({ needs, ...m }) => ({ ...m, efforts: CLAUDE_EFFORTS, ...(tooOld(needs) ? { needs, have } : {}) }));
  const json = readCached(claudeGlobalConfigFile(baseHome(cfg, 'claude', env), env));
  for (const o of json?.additionalModelOptionsCache ?? []) {
    const id = typeof o?.value === 'string' ? o.value : null;
    if (o?.disabled || /^cc-update-required/.test(id ?? '')) {
      // it names a model this Claude Code cannot run yet: { label: 'Opus 5.6 (disabled)', description: 'Update to 2.1.354+ …' }
      const label = String(o.label ?? '').replace(/\s*\(disabled\)$/i, '');
      const needs = /\d+\.\d+\.\d+/.exec(o.description ?? '')?.[0] ?? null;
      const known = out.find((m) => m.label === label);
      if (!label || (needs && have && !tooOld(needs))) continue; // said before the last update
      if (known) Object.assign(known, { needs: needs ?? '', have });
      else out.push({ id, label, efforts: CLAUDE_EFFORTS, needs: needs ?? '', have });
      continue;
    }
    if (id && !out.some((m) => m.id === id)) out.push({ id, label: `${o.label ?? id}${/\[1m\]$/i.test(id) ? ' (1M ngữ cảnh)' : ''}`, description: o.description ?? null, efforts: CLAUDE_EFFORTS });
  }
  return out;
}

/*
 * Gemini CLI: its aliases (auto picks per request) and the models it names; any other id can be
 * typed by hand. It has no reasoning-effort setting.
 */
const GEMINI_MODELS = [
  { id: 'auto', label: 'Auto (Gemini CLI tự chọn)' },
  { id: 'pro', label: 'Pro (alias, bản mới nhất)' },
  { id: 'flash', label: 'Flash (alias, bản mới nhất)' },
  { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro (preview)' },
  { id: 'gemini-3-pro-preview', label: 'Gemini 3 Pro (preview)' },
  { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash (preview)' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
];

export function geminiModels() {
  return GEMINI_MODELS.map((m) => ({ ...m, efforts: [] }));
}

/** Models of each API service run through Claude Code (GLM, DeepSeek), for its accounts' pickers. */
export function backendModels() {
  return Object.fromEntries(Object.values(BACKENDS).map((b) => [b.id, b.models.map((m) => ({ ...m, efforts: CLAUDE_EFFORTS }))]));
}

export function listModels(cfg, env = process.env) {
  // agy is asked only when an Antigravity account exists (it spawns the CLI)
  const agy = Object.values(cfg.profiles ?? {}).some((p) => p.provider === 'agy') ? agyModels(cfg, { env, efforts: PROVIDERS.agy.efforts }) : [];
  // ZCode runs the model its plan gives (no per-run choice): nothing to pick
  return { claude: claudeModels(cfg, env), codex: codexModels(cfg, env), gemini: geminiModels(), agy, zcli: [], ...backendModels() };
}

/** Reasoning levels this model accepts, when the catalogue knows the model; else null. */
export function modelEfforts(cfg, providerId, model, env = process.env) {
  if (!model) return null;
  if (providerId === 'gemini' || providerId === 'agy' || providerId === 'zcli') return null;
  const list = providerId === 'codex' ? codexModels(cfg, env) : claudeModels(cfg, env);
  const hit = list.find((m) => m.id === model);
  return hit?.efforts?.length ? hit.efforts : null;
}
