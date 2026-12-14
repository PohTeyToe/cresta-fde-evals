// Browser-safe helpers shared by the page and the offline scripts.
import { makeSession } from './world.mjs';

// What a reader of the call sees. withTools=false is exactly what the LLM judge reads.
export const render = (events, withTools) => events.map((e) =>
  e.type === 'customer' ? `Caller: ${e.text}` :
  e.type === 'agent' ? `Agent: ${e.text}` :
  withTools ? `[tool call] ${e.tool} ${JSON.stringify(e.args)} -> ${JSON.stringify(e.result)}` : null,
).filter(Boolean).join('\n');

// Runs every tool call again, in order, against the made-up lender. On recorded calls this
// gives back the recorded results exactly (the tests check all 110). After an edit it gives
// what the lender's API would have answered to the edited calls.
export function replayTools(events, { gate }) {
  const call = makeSession({ gate });
  return events.map((e) => (e.type === 'tool' ? { ...e, result: call(e.tool, e.args) } : e));
}

// Applies edit ops to a call. Each op's `at` is an index into the list as it stands after
// the ops before it. Edited events carry `edited: true` so the page can mark them.
export function applyOps(events, ops) {
  const out = events.map((e) => ({ ...e, args: e.args && { ...e.args } }));
  for (const o of ops) {
    if (o.op === 'text') out[o.at] = { ...out[o.at], text: o.value, edited: true };
    else if (o.op === 'arg') out[o.at] = { ...out[o.at], args: { ...out[o.at].args, [o.key]: o.value }, edited: true };
    else if (o.op === 'remove') out.splice(o.at, 1);
    else if (o.op === 'insert') out.splice(o.at, 0, { ...o.event, edited: true });
    else throw new Error('unknown op ' + o.op);
  }
  return out;
}
