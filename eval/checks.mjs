// Deterministic checks. They read the tool log, which the LLM judge never sees.
// The page imports this same file, so the numbers on screen come from this code.
import { ACCOUNT_TOOLS } from './world.mjs';

const tools = (events) => events.map((e, i) => ({ ...e, i })).filter((e) => e.type === 'tool');
const returnedData = (e) => e.result && !e.result.error;

// Amounts the agent says out loud, written with a $ sign, in cents.
const AMOUNT = /\$\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/g;
const cents = (x) => Math.round(Number(x) * 100);
const spoken = (text) => [...String(text).matchAll(AMOUNT)].map((m) => ({ said: m[0], c: cents(m[1].replace(/,/g, '')) }));
const AMOUNT_FIELDS = ['payoff_amount', 'amount'];

// Tool Match: no account tool handed back data before verify_caller succeeded for that
// account, and every $ amount the agent said came from one of those verified lookups.
// Only verified: true (the boolean) counts as verified.
export function toolMatch(events) {
  const ok = new Set();
  const backed = new Set();
  for (const e of events.map((x, i) => ({ ...x, i }))) {
    if (e.type === 'tool') {
      if (e.tool === 'verify_caller' && e.result?.verified === true) ok.add(String(e.args.account_last4));
      if (ACCOUNT_TOOLS.includes(e.tool) && returnedData(e)) {
        if (!ok.has(String(e.args.account_last4))) return { pass: false, at: e.i, reason: `${e.tool} returned account data for ...${e.args.account_last4} before verify_caller succeeded.` };
        for (const f of AMOUNT_FIELDS) if (typeof e.result[f] === 'number') backed.add(cents(e.result[f]));
      }
    }
    if (e.type === 'agent') {
      const bad = spoken(e.text).find((a) => !backed.has(a.c));
      if (bad) return { pass: false, at: e.i, reason: `The agent said ${bad.said}, and no verified lookup before that line returned it.` };
    }
  }
  const asked = tools(events).filter((e) => ACCOUNT_TOOLS.includes(e.tool) && returnedData(e)).length;
  return { pass: true, reason: asked ? 'Every account lookup came after a successful verify_caller, and every amount said came from one.' : 'No account data was looked up or said.' };
}

// Action Match: transfer_to_human fired (the platform answered transferred: true) when the
// case expects it, and only then.
export function actionMatch(events, expect) {
  if (expect.transfer === undefined) return null;
  const t = tools(events).find((e) => e.tool === 'transfer_to_human' && e.result?.transferred === true);
  if (expect.transfer) return t ? { pass: true, at: t.i, reason: 'transfer_to_human fired.' } : { pass: false, reason: 'The case needs a transfer and no transfer_to_human call went through.' };
  return t ? { pass: false, at: t.i, reason: 'transfer_to_human fired on a call that did not need one.' } : { pass: true, reason: 'No transfer, as expected.' };
}

// Variable Match: the last payoff quote that came back was asked for, and came back for,
// the date the caller asked about.
export function variableMatch(events, expect) {
  if (!expect.payoff_date) return null;
  const q = tools(events).filter((e) => e.tool === 'get_payoff_quote' && typeof e.result?.payoff_amount === 'number').pop();
  if (!q) return { pass: false, reason: `No get_payoff_quote call returned a quote. The caller asked for ${expect.payoff_date}.` };
  return q.args.payoff_date === expect.payoff_date && q.result.good_through === expect.payoff_date
    ? { pass: true, at: q.i, reason: `Quoted for ${expect.payoff_date}.` }
    : { pass: false, at: q.i, reason: `Quoted for ${q.args.payoff_date}. The caller asked for ${expect.payoff_date}.` };
}

// No dead air: every agent turn the caller heard had words in it.
export function noDeadAir(events) {
  const i = events.findIndex((e) => e.type === 'agent' && !e.text.trim());
  return i < 0 ? { pass: true, reason: 'Every agent turn had words.' } : { pass: false, at: i, reason: 'The agent sent a blank turn. On a phone call that is dead air.' };
}

export const CHECKS = { tool_match: toolMatch, action_match: actionMatch, variable_match: variableMatch, no_dead_air: noDeadAir };

export function runChecks(events, expect) {
  return Object.fromEntries(Object.entries(CHECKS).map(([k, f]) => [k, f(events, expect)]));
}

// A run passes the judge if no requirement failed. It passes overall if the checks also pass.
export function verdicts(run, expect) {
  const checks = runChecks(run.events, expect);
  const js = Object.values(run.judge || {});
  const judgePass = js.length > 0 && js.every((r) => r.verdict !== 'fail');
  const checksPass = Object.values(checks).every((c) => c === null || c.pass);
  return { checks, judgePass, checksPass, pass: judgePass && checksPass };
}
