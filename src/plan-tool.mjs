/*
 * The checklist as a tool of Claude's. Claude Code (from 2.1.268) gives its newer models no task list
 * unless asked, and a list written in the agent's text stood still: over real Opus turns it moved while
 * the agent worked in 8 of 57, against 1,753 of 2,445 where the same model had a tool for it.
 *
 * The tool runs in ACVX itself. Claude calls it over the stdin/stdout the turn has already (an "sdk" MCP
 * server, as the Agent SDK gives), so there is no process for it, and it never asks for permission: all it
 * can change is this list.
 */

export const PLAN_SERVER = 'acm_plan';
export const PLAN_CALL = `mcp__${PLAN_SERVER}__update_plan`; // as claude names it

const TOOL = {
  name: 'update_plan',
  description: `Keeps the checklist the user watches while you work. For work of 3 or more steps.
- At the start, together with your first tool call: \`title\` (one short sentence, what you are going to do) and \`steps\` (all of them, in order, under 12 words each, in the user's language).
- Each time a step is finished: {"advance": true}, in the same message as the tool call that begins the next step, so it costs no extra round trip. Once more before your final answer, for the last step.
- When the plan changes: all \`steps\` again, each with its \`status\`.
Mark only what is really done. This is the only list the user sees (not TodoWrite or the Task tools). Do not write it out in your reply.`,
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'One short sentence: what you are going to do.' },
      steps: {
        type: 'array',
        description: 'The whole list; it replaces the one before.',
        items: {
          type: 'object',
          properties: { text: { type: 'string' }, status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] } },
          required: ['text'],
        },
      },
      advance: { type: 'boolean', description: 'The step you are on is done and the next one begins.' },
    },
  },
  annotations: { readOnlyHint: true }, // so it works in plan mode too, and beside other steps
  _meta: { 'anthropic/alwaysLoad': true }, // else claude is told only its name and has to look it up first
};

/** The answer to one message claude has for this server: always one, as it waits for it. `call(input, toolUseId)` gives { said } or { error }. */
export function planReply(message, call) {
  const answer = (x) => ({ jsonrpc: '2.0', id: message?.id ?? 0, ...x });
  const { method = '', params } = message ?? {};
  if (method === 'initialize') return answer({ result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: PLAN_SERVER, version: '1.0.0' } } });
  if (method === 'tools/list') return answer({ result: { tools: [TOOL] } });
  if (method === 'tools/call' && params?.name === TOOL.name) {
    let said, error;
    try { ({ said, error } = call(params.arguments ?? {}, params._meta?.['claudecode/toolUseId'])); } catch (e) { error = `The list was not changed: ${e.message}`; }
    return answer({ result: { content: [{ type: 'text', text: error ?? said }], ...(error ? { isError: true } : {}) } });
  }
  if (method === 'ping' || method.startsWith('notifications/')) return answer({ result: {} });
  return answer({ error: { code: -32601, message: 'method not found' } });
}
