// The chat's browser for Gemini CLI. Its settings can only name a server for a whole account, so the entry
// there is the same for every chat (geminiBrowser in runners.mjs) and each turn's environment says which
// browser. Started without one (a turn with no browser, Gemini CLI in your terminal): a server with no tools.
import { createInterface } from 'node:readline';

if (process.env.ACVX_GEMINI_BROWSER) {
  process.argv.splice(2, Infinity, ...JSON.parse(process.env.ACVX_GEMINI_BROWSER));
  delete process.env.ACVX_GEMINI_BROWSER;
  await import('./codex-browser.mjs'); // asks on acm's card before each action
} else {
  createInterface({ input: process.stdin }).on('line', (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg?.id == null || !msg.method) return;
    const result = msg.method === 'initialize'
      ? { protocolVersion: msg.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'acvx-browser', version: '1.0.0' } }
      : msg.method === 'tools/list' ? { tools: [] } : {};
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })}\n`);
  });
}
