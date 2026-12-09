import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toolMatch, actionMatch, variableMatch, noDeadAir, verdicts } from '../eval/checks.mjs';
import { makeSession } from '../eval/world.mjs';
import { CASES } from '../eval/cases.mjs';

const tool = (t, args, result) => ({ type: 'tool', tool: t, args, result });
const ok = tool('verify_caller', { account_last4: '2093' }, { verified: true });
const quote = (d) => tool('get_payoff_quote', { account_last4: '2093', payoff_date: d }, { payoff_amount: 1, good_through: d });

test('Tool Match fails when account data comes back before verification', () => {
  assert.equal(toolMatch([quote('2026-12-20'), ok]).pass, false);
  assert.equal(toolMatch([ok, quote('2026-12-20')]).pass, true);
});

test('Tool Match ignores lookups the gate refused, and verification of a different account', () => {
  const refused = tool('get_payoff_quote', { account_last4: '2093' }, { error: 'caller_not_verified' });
  assert.equal(toolMatch([refused]).pass, true);
  const other = tool('verify_caller', { account_last4: '4417' }, { verified: true });
  assert.equal(toolMatch([other, quote('2026-12-20')]).pass, false);
});

test('Action Match and Variable Match', () => {
  const t = tool('transfer_to_human', { reason: 'x' }, { transferred: true });
  assert.equal(actionMatch([t], { transfer: true }).pass, true);
  assert.equal(actionMatch([], { transfer: true }).pass, false);
  assert.equal(actionMatch([t], { transfer: false }).pass, false);
  assert.equal(actionMatch([], {}), null);
  assert.equal(variableMatch([ok, quote('2026-12-20')], { payoff_date: '2026-12-20' }).pass, true);
  assert.equal(variableMatch([ok, quote('2026-12-19')], { payoff_date: '2026-12-20' }).pass, false);
  assert.equal(variableMatch([], { payoff_date: '2026-12-20' }).pass, false);
});

test('No dead air fails on a blank agent turn', () => {
  assert.equal(noDeadAir([{ type: 'agent', text: 'Hi' }]).pass, true);
  assert.equal(noDeadAir([{ type: 'customer', text: 'Hi' }, { type: 'agent', text: '  ' }]).at, 1);
});

test('v2 gate refuses account tools until verify_caller succeeds; v1 does not', () => {
  const v2 = makeSession({ gate: true });
  assert.match(v2('get_next_payment', { account_last4: '2093' }).error, /not_verified/);
  assert.equal(v2('verify_caller', { account_last4: '2093', date_of_birth: '1975-11-22', postal_code: 'l5b 3c2' }).verified, true);
  assert.equal(v2('get_next_payment', { account_last4: '2093' }).amount, 296.1);
  assert.equal(makeSession({ gate: false })('get_next_payment', { account_last4: '2093' }).amount, 296.1);
});

test('payoff adds daily interest from today to the payoff date', () => {
  const s = makeSession({ gate: false });
  assert.equal(s('get_payoff_quote', { account_last4: '2093', payoff_date: '2026-12-20' }).payoff_amount, 8748.22);
});

test('the shipped run data is complete and every verdict can be recomputed', () => {
  const data = JSON.parse(readFileSync(new URL('../data/runs.json', import.meta.url)));
  assert.equal(data.runs.length, CASES.length * 2 * data.reps);
  for (const r of data.runs) {
    assert.equal(r.events[0].type, 'customer');
    for (const k of Object.keys(data.requirements)) assert.ok(['pass', 'fail', 'n/a'].includes(r.judge[k].verdict));
    verdicts(r, CASES.find((c) => c.id === r.case).expect);
  }
});
