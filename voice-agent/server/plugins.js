// Plugins: optional pieces that live in plugins/<name>/ and can be added or removed without touching the agent.
//
// A plugin's index.js exports default { name, route?, declarations?, handlers?, events? }:
//   route(req, res, url)   answers its own web addresses; returns true if it handled the request
//   declarations           tools for the voice agent (each says when to call it)
//   handlers(ctx)          those tools' code; ctx = { user, events, context(), state } from the tool runner
//   events                 names of events it emits that the talk page should receive
//   wantsLocation          true if its tools use where the phone is
//
// PLUGINS       which plugins are loaded at all (their web addresses work). Default: nearby.
// VOICE_PLUGINS which of those also give their tools to the voice agent. Default: none, so adding a plugin never
//               changes how the agent behaves on a call until it is switched on here.
const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);
const names = list(process.env.PLUGINS ?? 'nearby'), voice = new Set(list(process.env.VOICE_PLUGINS));

export const plugins = [];
for (const n of names) {
  try { plugins.push((await import(`../plugins/${n}/index.js`)).default); }
  catch (e) { console.error(`plugin ${n} not loaded: ${e.message}`); }
}
const speaking = plugins.filter((p) => voice.has(p.name));

export const voiceDeclarations = speaking.flatMap((p) => p.declarations || []);
export const voiceWantsLocation = speaking.some((p) => p.wantsLocation); // the talk page then asks the phone where it is
export const voiceEvents =speaking.flatMap((p) => p.events || []);
export function voiceHandlers(ctx) { return Object.assign({}, ...speaking.map((p) => (p.handlers ? p.handlers(ctx) : {}))); }
export async function pluginRoute(req, res, url) {
  for (const p of plugins) if (p.route && await p.route(req, res, url)) return true;
  return false;
}
