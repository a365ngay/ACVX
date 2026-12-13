/*
 * acm extension: keeps one WebSocket to acm on this computer (address and key in config.js,
 * written by acm) and does what acm asks for this profile: list / open / close tabs, and send
 * DevTools commands to a tab through chrome.debugger. Nothing is sent anywhere else.
 */
import { ACM_URL, ACM_KEY } from './config.js';

const VERSION = chrome.runtime.getManifest().version;
let ws = null;
let alive = null;
const attached = new Set(); // tab ids this extension is debugging

async function instanceId() {
  const { id } = await chrome.storage.local.get('id');
  if (id) return id;
  const fresh = crypto.randomUUID();
  await chrome.storage.local.set({ id: fresh });
  return fresh;
}
const kind = () => (navigator.userAgentData?.brands ?? []).some((b) => /Edge/i.test(b.brand)) ? 'edge' : 'chrome';
const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
const setStatus = (status) => chrome.storage.session.set({ status, at: Date.now() }).catch(() => {});
const tabInfo = (t) => ({ tabId: t.id, title: t.title ?? '', url: t.url ?? t.pendingUrl ?? '', active: t.active, windowId: t.windowId, openerTabId: t.openerTabId ?? null });
const newer = (a, b) => {
  const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

/*
 * The tabs an agent drives sit in an orange "ACVX" tab group (groups titled "acm" by older versions count too), one group per agent turn (key) and
 * window. Only tabs acm asks for are grouped; your own groups are left alone.
 */
const OUR_GROUPS = ['ACVX', 'acm'];
async function groupTab(tabId, key) {
  const tab = await chrome.tabs.get(tabId);
  if (tab.groupId !== -1 && tab.groupId != null) {
    const g = await chrome.tabGroups.get(tab.groupId).catch(() => null);
    if (g && !OUR_GROUPS.includes(g.title)) return null; // in a group of yours: not moved
  }
  const store = (await chrome.storage.session.get('groups')).groups ?? {};
  const slot = `${key}:${tab.windowId}`;
  let groupId = store[slot];
  if (groupId != null && !(await chrome.tabGroups.get(groupId).catch(() => null))) groupId = undefined;
  groupId = await chrome.tabs.group({ tabIds: [tabId], ...(groupId != null ? { groupId } : { createProperties: { windowId: tab.windowId } }) });
  await chrome.tabGroups.update(groupId, { title: 'ACVX', color: 'orange', collapsed: false });
  store[slot] = groupId;
  await chrome.storage.session.set({ groups: store });
  return groupId;
}
async function ungroupKey(key, tabIds) {
  const store = (await chrome.storage.session.get('groups')).groups ?? {};
  const mine = new Set(Object.entries(store).filter(([k]) => k.startsWith(`${key}:`)).map(([, g]) => g));
  const tabs = await Promise.all((tabIds ?? []).map((id) => chrome.tabs.get(id).catch(() => null)));
  const ids = tabs.filter((t) => t && mine.has(t.groupId)).map((t) => t.id);
  if (ids.length) await chrome.tabs.ungroup(ids).catch(() => {});
  for (const k of Object.keys(store)) if (k.startsWith(`${key}:`)) delete store[k];
  await chrome.storage.session.set({ groups: store });
}
const shown = (t) => !/^(chrome|edge|devtools|chrome-extension|extension):/.test(t.url ?? t.pendingUrl ?? '');

async function connect() {
  if (ws && ws.readyState <= 1) return;
  try { ws = new WebSocket(`${ACM_URL.replace(/^http/, 'ws')}/ext`); } catch { return; }
  setStatus('connecting');
  ws.onopen = async () => {
    send({ type: 'hello', key: ACM_KEY, id: await instanceId(), kind: kind(), version: VERSION });
    clearInterval(alive);
    alive = setInterval(() => send({ type: 'ping' }), 20_000); // keeps the service worker awake
  };
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } handle(m); };
  ws.onclose = () => { clearInterval(alive); ws = null; setStatus('offline'); setTimeout(connect, 3000); };
  ws.onerror = () => {};
}

async function handle(m) {
  if (m.type === 'welcome') {
    // acm has a newer copy of this extension in its folder: load it (an unpacked extension reloads from disk)
    // once per version: if the folder still holds the old copy, no reload loop
    if (m.version && newer(m.version, VERSION)) {
      const { triedReload } = await chrome.storage.local.get('triedReload');
      if (triedReload !== m.version) { await chrome.storage.local.set({ triedReload: m.version }); chrome.runtime.reload(); return; }
    }
    await chrome.storage.session.set({ name: m.name ?? null }); setStatus('online'); return;
  }
  if (m.type !== 'call') return;
  const reply = (result, error) => send({ type: 'reply', id: m.id, ...(error ? { error: String(error.message ?? error) } : { result }) });
  try {
    const a = m.args ?? {};
    switch (m.cmd) {
      case 'tabs': return reply((await chrome.tabs.query({})).filter(shown).map(tabInfo));
      case 'create': {
        const t = await chrome.tabs.create({ url: a.url || 'about:blank', active: Boolean(a.active) });
        return reply(tabInfo(t));
      }
      case 'close': await chrome.tabs.remove(a.tabId); return reply(true);
      case 'activate': await chrome.tabs.update(a.tabId, { active: true }); return reply(true);
      case 'group': return reply(await groupTab(a.tabId, String(a.key ?? 'acm')));
      case 'ungroup': await ungroupKey(String(a.key ?? 'acm'), a.tabIds); return reply(true);
      case 'attach':
        if (!attached.has(a.tabId)) {
          await chrome.debugger.attach({ tabId: a.tabId }, '1.3');
          attached.add(a.tabId);
        }
        return reply(true);
      case 'detach':
        if (attached.has(a.tabId)) { attached.delete(a.tabId); await chrome.debugger.detach({ tabId: a.tabId }).catch(() => {}); }
        return reply(true);
      case 'cdp': {
        if (!attached.has(a.tabId)) { await chrome.debugger.attach({ tabId: a.tabId }, '1.3'); attached.add(a.tabId); }
        const target = a.sessionId ? { tabId: a.tabId, sessionId: a.sessionId } : { tabId: a.tabId };
        return reply(await chrome.debugger.sendCommand(target, a.method, a.params ?? {}) ?? {});
      }
      default: return reply(null, new Error(`Lệnh không hỗ trợ: ${m.cmd}`));
    }
  } catch (error) { reply(null, error); }
}

chrome.debugger.onEvent.addListener((src, method, params) => {
  if (src.tabId != null) send({ type: 'event', tabId: src.tabId, sessionId: src.sessionId ?? null, method, params });
});
chrome.debugger.onDetach.addListener((src, reason) => {
  attached.delete(src.tabId);
  send({ type: 'detached', tabId: src.tabId, reason });
});
chrome.tabs.onCreated.addListener((t) => send({ type: 'tab', change: 'created', tab: tabInfo(t) }));
chrome.tabs.onUpdated.addListener((id, info, t) => { if (info.url || info.title || info.status) send({ type: 'tab', change: 'updated', tab: tabInfo(t) }); });
chrome.tabs.onRemoved.addListener((tabId) => { attached.delete(tabId); send({ type: 'tab', change: 'removed', tab: { tabId } }); });

// a sleeping service worker reconnects on this alarm: 30 s is the shortest Chrome allows
chrome.alarms.create('acm-keepalive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => connect());
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
connect();
