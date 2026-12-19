/*
 * An agent's browser tools (chrome-devtools-mcp / puppeteer) expect a whole browser over the
 * DevTools protocol. With acm's extension there is no such endpoint: the extension can only debug
 * single tabs. So acm plays the browser for the agent:
 *
 * - the "browser" has only the chat's work tab and the tabs the agent opens (and pop-ups they
 *   open): your other tabs do not exist for the agent, it cannot read or touch them
 * - Target.* (list, create, close, attach, auto-attach) is answered by acm from the extension's
 *   tab list; everything sent to a page goes to that tab through chrome.debugger
 * - when the agent leaves, its tabs stay open (they are your browser's tabs) but are let go
 * - the tabs it acts on show what it does (browser-overlay.mjs), taken off when it leaves, and sit
 *   in an orange "acm" tab group while it works (ungrouped when it leaves)
 */
import { randomUUID } from 'node:crypto';

import { createPageOverlay } from './browser-overlay.mjs';
import { holdExtTab } from './cdp.mjs';

const pageInfo = (t, attached) => ({ targetId: `tab-${t.tabId}`, type: 'page', title: t.title ?? '', url: t.url ?? '', attached, canAccessOpener: false, ...(t.openerTabId != null ? { openerId: `tab-${t.openerTabId}` } : {}) });
// Chrome also lists each tab as a "tab" target that holds its page; puppeteer attaches to that
// and reaches the page from inside it (it asks not to have pages attached directly)
const tabInfo = (t, attached) => ({ targetId: `tabt-${t.tabId}`, type: 'tab', title: t.title ?? '', url: t.url ?? '', attached, canAccessOpener: false });
/** Does a TargetFilter let this type through? First matching entry decides; no filter: not "tab"/"browser". */
const passes = (filter, type) => {
  if (!Array.isArray(filter) || !filter.length) return type !== 'tab' && type !== 'browser';
  const hit = filter.find((f) => !f?.type || f.type === type);
  return Boolean(hit) && !hit.exclude;
};
const tabOf = (targetId) => (/^tabt?-(\d+)$/.exec(String(targetId ?? '')) ?? [])[1];
const isTabTarget = (targetId) => /^tabt-/.test(String(targetId ?? ''));

export function serveExtAgent(ws, hub, inst, { workTab }) {
  const visible = new Map(); // tabId (number) -> last tab info
  const sessions = new Map(); // page sessionId -> tabId
  const sessionOf = new Map(); // tabId -> page sessionId
  const tabSessions = new Map(); // "tab" target sessionId -> tabId
  const tabSessionOf = new Map(); // tabId -> "tab" target sessionId
  const children = new Map(); // sessionId of a frame/worker inside a page (out-of-process iframe…) -> tabId
  const autoOn = new Set(); // tabs whose page session has auto-attach on (switched off when the agent leaves)
  const overlays = new Map(); // tabId -> its overlay (made when the agent first acts there)
  let queue = Promise.resolve(); // page commands go on in the order sent, after their overlay step
  let discover = { page: false, tab: false };
  let auto = { page: false, tab: false };
  let n = 0;
  const groupKey = randomUUID().slice(0, 8); // this agent's tab group
  const out = (m) => ws.send(JSON.stringify(m));
  const ok = (id, result = {}) => out({ id, result });
  const fail = (id, message) => out({ id, error: { code: -32000, message } });
  const announce = (t, method = 'Target.targetCreated') => {
    if (discover.tab) out({ method, params: { targetInfo: tabInfo(t, tabSessionOf.has(t.tabId)) } });
    if (discover.page) out({ method, params: { targetInfo: pageInfo(t, sessionOf.has(t.tabId)) } });
  };

  async function refresh() {
    const tabs = await hub.call(inst, 'tabs');
    const byId = new Map(tabs.map((t) => [t.tabId, t]));
    for (const id of [...visible.keys()]) { const t = byId.get(id); if (t) visible.set(id, t); else visible.delete(id); }
  }
  function show(t) {
    if (visible.has(t.tabId)) return;
    visible.set(t.tabId, t);
    holdExtTab(inst, String(t.tabId), true);
    announce(t);
    // an older extension does not know "group": then there is just no group
    hub.call(inst, 'group', { tabId: t.tabId, key: groupKey }).catch(() => {});
  }
  /** The page's session; parent: the "tab" session it is reached from (the event goes there). */
  async function attach(tabId, { event = true, parent = tabSessionOf.get(tabId) } = {}) {
    if (sessionOf.has(tabId)) return sessionOf.get(tabId);
    await hub.call(inst, 'attach', { tabId });
    if (sessionOf.has(tabId)) return sessionOf.get(tabId);
    const sid = `acm-${inst.slice(0, 4)}-${tabId}-${++n}`;
    sessions.set(sid, tabId);
    sessionOf.set(tabId, sid);
    if (event) out({ method: 'Target.attachedToTarget', params: { sessionId: sid, targetInfo: pageInfo(visible.get(tabId), true), waitingForDebugger: false }, ...(parent ? { sessionId: parent } : {}) });
    return sid;
  }
  function attachTab(tabId) {
    if (tabSessionOf.has(tabId)) return tabSessionOf.get(tabId);
    const sid = `acmt-${inst.slice(0, 4)}-${tabId}-${++n}`;
    tabSessions.set(sid, tabId);
    tabSessionOf.set(tabId, sid);
    out({ method: 'Target.attachedToTarget', params: { sessionId: sid, targetInfo: tabInfo(visible.get(tabId), true), waitingForDebugger: false } });
    return sid;
  }
  async function autoAttachTab(tabId) {
    if (auto.tab) attachTab(tabId);
    else if (auto.page) await attach(tabId);
  }
  function dropPage(tabId) {
    const sid = sessionOf.get(tabId);
    if (!sid) return;
    const parent = tabSessionOf.get(tabId);
    sessions.delete(sid); sessionOf.delete(tabId);
    out({ method: 'Target.detachedFromTarget', params: { sessionId: sid, targetId: `tab-${tabId}` }, ...(parent ? { sessionId: parent } : {}) });
  }
  function dropTab(tabId) {
    const sid = tabSessionOf.get(tabId);
    if (!sid) return;
    tabSessions.delete(sid); tabSessionOf.delete(tabId);
    out({ method: 'Target.detachedFromTarget', params: { sessionId: sid, targetId: `tabt-${tabId}` } });
  }
  function drop(tabId, reason = 'target_closed') {
    dropPage(tabId);
    if (reason !== 'target_closed') return;
    dropTab(tabId);
    if (visible.has(tabId)) {
      visible.delete(tabId);
      holdExtTab(inst, String(tabId), false);
      if (discover.page) out({ method: 'Target.targetDestroyed', params: { targetId: `tab-${tabId}` } });
      if (discover.tab) out({ method: 'Target.targetDestroyed', params: { targetId: `tabt-${tabId}` } });
    }
  }

  const stop = hub.listen(inst, (m) => {
    if (m.type === 'closed') { ws.close(); return; }
    if (m.type === 'event') {
      // frames in their own process (accounts.google.com, ads…) have their own sessions: puppeteer
      // waits for them to load too, so they are passed on as the browser would
      const sid = m.sessionId ? (children.has(m.sessionId) ? m.sessionId : null) : sessionOf.get(m.tabId);
      if (!sid) return;
      if (m.method === 'Target.attachedToTarget' && m.params?.sessionId) children.set(m.params.sessionId, m.tabId);
      if (m.method === 'Target.detachedFromTarget') children.delete(m.params?.sessionId);
      out({ method: m.method, params: m.params, sessionId: sid });
      return;
    }
    if (m.type === 'detached') { drop(m.tabId, 'detached'); return; }
    if (m.type === 'tab') {
      const t = m.tab;
      if (m.change === 'removed') { drop(t.tabId); return; }
      if (m.change === 'created' && t.openerTabId != null && visible.has(t.openerTabId)) {
        // a pop-up of the agent's tab is the agent's too
        show(t);
        autoAttachTab(t.tabId).catch(() => {});
        return;
      }
      if (m.change === 'updated' && visible.has(t.tabId)) {
        visible.set(t.tabId, t);
        announce(t, 'Target.targetInfoChanged');
      }
    }
  });

  async function browserCall(id, method, p = {}) {
    switch (method) {
      case 'Browser.getVersion': return ok(id, { protocolVersion: '1.3', product: 'Chrome/acm-extension', revision: '', userAgent: '', jsVersion: '' });
      case 'Target.getBrowserContexts': return ok(id, { browserContextIds: [] });
      case 'Target.setDiscoverTargets':
        discover = p.discover ? { page: passes(p.filter, 'page'), tab: passes(p.filter, 'tab') } : { page: false, tab: false };
        // like the browser: the targets there are now come before the reply
        if (discover.page || discover.tab) { await refresh(); for (const t of visible.values()) announce(t); }
        return ok(id);
      case 'Target.setAutoAttach':
        auto = p.autoAttach ? { page: passes(p.filter, 'page'), tab: passes(p.filter, 'tab') } : { page: false, tab: false };
        if (auto.page || auto.tab) { await refresh(); for (const t of visible.values()) await autoAttachTab(t.tabId).catch(() => {}); }
        return ok(id);
      case 'Target.getTargets': {
        await refresh();
        const withTabs = passes(p.filter, 'tab');
        return ok(id, { targetInfos: [...visible.values()].flatMap((t) => [...(withTabs ? [tabInfo(t, tabSessionOf.has(t.tabId))] : []), pageInfo(t, sessionOf.has(t.tabId))]) });
      }
      case 'Target.getTargetInfo': {
        if (!p.targetId) return ok(id, { targetInfo: { targetId: 'browser', type: 'browser', title: '', url: '', attached: true } });
        await refresh();
        const t = visible.get(Number(tabOf(p.targetId)));
        if (!t) return fail(id, 'No target with given id found');
        return ok(id, { targetInfo: isTabTarget(p.targetId) ? tabInfo(t, tabSessionOf.has(t.tabId)) : pageInfo(t, sessionOf.has(t.tabId)) });
      }
      case 'Target.attachToTarget': {
        const tabId = Number(tabOf(p.targetId));
        if (!visible.has(tabId)) return fail(id, 'No target with given id found');
        return ok(id, { sessionId: isTabTarget(p.targetId) ? attachTab(tabId) : await attach(tabId, { parent: null }) });
      }
      case 'Target.detachFromTarget': {
        const tabId = sessions.get(p.sessionId);
        if (tabId != null) dropPage(tabId);
        const tabT = tabSessions.get(p.sessionId);
        if (tabT != null) { dropPage(tabT); dropTab(tabT); }
        return ok(id);
      }
      case 'Target.createTarget': {
        const t = await hub.call(inst, 'create', { url: p.url || 'about:blank', active: false });
        show(t);
        await autoAttachTab(t.tabId).catch(() => {});
        return ok(id, { targetId: `tab-${t.tabId}` });
      }
      case 'Target.closeTarget': {
        const tabId = Number(tabOf(p.targetId));
        if (!visible.has(tabId)) return fail(id, 'No target with given id found');
        await hub.call(inst, 'close', { tabId });
        return ok(id, { success: true });
      }
      case 'Target.activateTarget': {
        const tabId = Number(tabOf(p.targetId));
        if (!visible.has(tabId)) return fail(id, 'No target with given id found');
        await hub.call(inst, 'activate', { tabId });
        return ok(id);
      }
      default:
        // browser-wide settings (downloads, permissions, window bounds…): accepted, not applied
        if (/^(Browser|Target|SystemInfo)\./.test(method)) return ok(id);
        return fail(id, `${method}: không hỗ trợ ở mức trình duyệt qua extension`);
    }
  }

  async function sessionCall(id, sid, method, p = {}) {
    const holder = tabSessions.get(sid);
    if (holder != null) {
      // a "tab" target: its only content is the page, attached when asked to
      if (method === 'Target.setAutoAttach' && p.autoAttach && passes(p.filter, 'page')) {
        try { await attach(holder, { parent: sid }); } catch (e) { return out({ id, sessionId: sid, error: { code: -32000, message: e.message } }); }
      }
      return out({ id, sessionId: sid, result: {} });
    }
    const child = children.get(sid);
    if (child != null) {
      try {
        out({ id, sessionId: sid, result: (await hub.call(inst, 'cdp', { tabId: child, sessionId: sid, method, params: p }, 60_000)) ?? {} });
      } catch (e) { out({ id, sessionId: sid, error: { code: -32000, message: e.message } }); }
      return undefined;
    }
    const tabId = sessions.get(sid);
    if (tabId == null) return out({ id, sessionId: sid, error: { code: -32001, message: 'Session with given id not found' } });
    if (method === 'Target.setAutoAttach') {
      // the page's own frames and workers (needs chrome.debugger child sessions; without them: as before)
      try {
        await hub.call(inst, 'cdp', { tabId, method, params: { ...p, flatten: true } }, 15_000);
        if (p.autoAttach) autoOn.add(tabId); else autoOn.delete(tabId);
      } catch { /* older browser: frames stay inside the page */ }
      return out({ id, sessionId: sid, result: {} });
    }
    if (method === 'Target.setDiscoverTargets') return out({ id, sessionId: sid, result: {} });
    if (method === 'Runtime.runIfWaitingForDebugger') return out({ id, sessionId: sid, result: {} });
    let ov = overlays.get(tabId);
    if (!ov) { ov = createPageOverlay((m, params) => hub.call(inst, 'cdp', { tabId, method: m, params }, 5000)); overlays.set(tabId, ov); }
    let pending;
    const go = () => {
      pending = ws.closed ? Promise.reject(new Error('closed')) // cut while this waited for its overlay step
        : hub.call(inst, 'cdp', { tabId, method, params: p }, 60_000);
      pending.catch(() => {});
    };
    queue = queue.then(() => (ov.wants(method) ? ov.before(method, p) : null)).catch(() => {}).then(go);
    await queue;
    try {
      const result = await pending;
      out({ id, sessionId: sid, result: result ?? {} });
    } catch (e) {
      out({ id, sessionId: sid, error: { code: -32000, message: e.message } });
    }
    if (ov.wants(method)) ov.after(method);
    return undefined;
  }

  ws.onMessage((text) => {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (typeof m.id !== 'number' || typeof m.method !== 'string') return;
    const run = m.sessionId ? sessionCall(m.id, m.sessionId, m.method, m.params) : browserCall(m.id, m.method, m.params);
    run.catch((e) => fail(m.id, e.message));
  });
  ws.onClose(() => {
    stop();
    for (const ov of overlays.values()) ov.end().catch(() => {});
    hub.call(inst, 'ungroup', { key: groupKey, tabIds: [...visible.keys()] }).catch(() => {});
    // or new frames in your tab would wait for a debugger that is gone
    for (const tabId of autoOn) hub.call(inst, 'cdp', { tabId, method: 'Target.setAutoAttach', params: { autoAttach: false, waitForDebuggerOnStart: false, flatten: true } }).catch(() => {});
    for (const tabId of [...visible.keys()]) holdExtTab(inst, String(tabId), false);
  });

  // the chat's work tab is in the "browser" from the start
  if (workTab) show(workTab);
}
