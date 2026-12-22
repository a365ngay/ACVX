/*
 * What an agent can do with the chat's Android emulator, as its MCP server (src/mobile-mcp.mjs) lists it.
 * What each one does is in desk.mjs, inside ACVX. `reads`: it only looks, so nobody is asked first.
 */
export const MOBILE_MCP_NAME = 'acm_mobile';
/** Antigravity CLI and ZCode take no MCP server for one chat. */
export const takesMobile = (provider) => !['agy', 'zcli'].includes(provider);

const n = { type: 'integer', description: 'its number in the list of elements' };
const px = (what) => ({ type: 'number', description: `${what}, in pixels of the screenshot` });

export const TOOLS = [
  { name: 'elements', reads: true, description: 'Read the screen as text: what can be used, numbered, and the texts. Every action below returns this list too, so call it only for a first look.' },
  { name: 'screenshot', reads: true, description: 'A picture of the screen, for what the list cannot tell: images, colours, layout, a game or a video.' },
  {
    name: 'tap', description: 'Tap an element by n or label, or a point of the screenshot by x and y.',
    props: { n, label: { type: 'string', description: 'its text' }, x: px('x'), y: px('y'), long: { type: 'boolean', description: 'press long' }, double: { type: 'boolean' } },
  },
  {
    name: 'type', description: 'Type into the input that has the cursor, or into input n.', required: ['text'],
    props: { text: { type: 'string' }, n, clear: { type: 'boolean', description: 'empty it first' }, enter: { type: 'boolean', description: 'press Enter after it' } },
  },
  {
    name: 'scroll', description: 'Bring what is further down (up, left, right) into view, in the largest list or the one that holds n.', required: ['to'],
    props: { to: { type: 'string', enum: ['down', 'up', 'left', 'right'] }, n },
  },
  {
    name: 'drag', description: 'Move a finger from one point to another: a slider, a map, a swipe on a card.', required: ['x', 'y', 'to_x', 'to_y'],
    props: { x: px('from x'), y: px('from y'), to_x: px('to x'), to_y: px('to y'), hold: { type: 'boolean', description: 'press long first, to pick something up' } },
  },
  { name: 'key', description: 'Press a key.', required: ['key'], props: { key: { type: 'string', enum: ['back', 'home', 'recents', 'enter', 'delete', 'tab', 'escape', 'up', 'down', 'left', 'right'] } } },
  { name: 'open_app', description: 'Open an app by its package or a part of it. Without app: lists the apps.', props: { app: { type: 'string' } } },
  {
    name: 'wait_for', reads: true, description: 'Wait until a text is on the screen, or with gone until it no longer is.', required: ['text'],
    props: { text: { type: 'string' }, gone: { type: 'boolean' }, seconds: { type: 'integer', description: 'at most 60, default 15' } },
  },
];

export const mcpTools = () => TOOLS.map(({ name, description, props = {}, required, reads }) => ({
  name, description, inputSchema: { type: 'object', properties: props, ...(required ? { required } : {}) }, annotations: { readOnlyHint: Boolean(reads) },
}));

/** What is wrong with these arguments, in words for the agent; null when nothing is. */
export function badArgs({ props = {}, required = [] }, args) {
  const type = { integer: Number.isInteger, number: Number.isFinite, string: (v) => typeof v === 'string', boolean: (v) => typeof v === 'boolean' };
  for (const k of required) if (args[k] == null) return `${k} is missing.`;
  for (const [k, v] of Object.entries(args)) {
    if (!props[k]) return `There is no ${k}. It takes: ${Object.keys(props).join(', ') || 'nothing'}.`;
    if (v != null && !type[props[k].type](v)) return `${k} must be of type ${props[k].type}.`;
    if (v != null && props[k].enum && !props[k].enum.includes(v)) return `${k} must be one of: ${props[k].enum.join(', ')}.`;
  }
  return null;
}
