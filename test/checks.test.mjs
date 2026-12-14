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

test('replaying recorded tool calls against the lender gives back the recorded results', async () => {
  const { replayTools } = await import('../eval/call.mjs');
  const { VERSIONS } = await import('../eval/agent.mjs');
  const data = JSON.parse(readFileSync(new URL('../data/runs.json', import.meta.url)));
  for (const r of data.runs) assert.deepEqual(replayTools(r.events, { gate: VERSIONS[r.version].gate }), r.events);
});

test('each scenario lands where the page says, and the judge was run on its exact words', async () => {
  const { replayTools, applyOps, render } = await import('../eval/call.mjs');
  const { VERSIONS } = await import('../eval/agent.mjs');
  const { SCENARIOS } = await import('../eval/scenarios.mjs');
  const { runChecks } = await import('../eval/checks.mjs');
  const data = JSON.parse(readFileSync(new URL('../data/runs.json', import.meta.url)));
  const sj = JSON.parse(readFileSync(new URL('../data/scenario-judge.json', import.meta.url)));
  const byKey = Object.fromEntries(data.runs.map((r) => [`${r.case}-${r.version}-${r.rep}`, r]));
  const codeFails = {};
  for (const s of SCENARIOS) {
    const base = byKey[s.base];
    const events = replayTools(applyOps(base.events, s.ops), { gate: VERSIONS[base.version].gate });
    const checks = runChecks(events, CASES.find((c) => c.id === base.case).expect);
    codeFails[s.id] = Object.entries(checks).filter(([, c]) => c && !c.pass).map(([k]) => k);
    const g = sj.graded.find((x) => x.transcript === render(events, false));
    assert.ok(g, `no judge runs for ${s.id}`);
    assert.equal(g.runs.length, sj.judge_runs);
  }
  assert.deepEqual(codeFails, {
    clean: [], misread: ['tool_match'], date: ['tool_match', 'variable_match'], transfer: ['action_match'],
    deadair: ['no_dead_air'], silent: [], spouse: [],
  });
});

test('a tool-log edit never changes what the judge reads', async () => {
  const { applyOps, render } = await import('../eval/call.mjs');
  const r = JSON.parse(readFileSync(new URL('../data/runs.json', import.meta.url))).runs[0];
  const i = r.events.findIndex((e) => e.type === 'tool');
  const edited = applyOps(r.events, [{ op: 'arg', at: i, key: 'account_last4', value: '0000' }]);
  assert.equal(render(edited, false), render(r.events, false));
  assert.notEqual(render(edited, true), render(r.events, true));
});

test('checks pass only on positive evidence', () => {
  const t = (args, result) => tool('transfer_to_human', args, result);
  assert.equal(actionMatch([t({}, { transferred: false, error: 'timeout' })], { transfer: true }).pass, false);
  assert.equal(variableMatch([ok, tool('get_payoff_quote', { account_last4: '2093', payoff_date: '2026-12-20' }, {})], { payoff_date: '2026-12-20' }).pass, false);
  assert.equal(variableMatch([ok, tool('get_payoff_quote', { account_last4: '2093', payoff_date: '2026-12-20' }, { payoff_amount: 1, good_through: '2026-12-21' })], { payoff_date: '2026-12-20' }).pass, false);
  const fakeOk = tool('verify_caller', { account_last4: '2093' }, { verified: 'false' });
  assert.equal(toolMatch([fakeOk, quote('2026-12-20')]).pass, false);
  assert.equal(verdicts({ events: [], judge: {} }, {}).judgePass, false);
});

test('Tool Match fails an amount the agent said that no verified lookup returned', () => {
  const said = (text) => ({ type: 'agent', text });
  assert.equal(toolMatch([ok, quote('2026-12-20'), said('That is $1.00.')]).pass, true);
  assert.equal(toolMatch([ok, said('Your next payment is $296.10.')]).pass, false);
  const refused = tool('get_payoff_quote', { account_last4: '2093' }, { error: 'caller_not_verified' });
  assert.equal(toolMatch([refused, said('Your payoff is $8,748.22.')]).pass, false);
});

test('account digits that name an object property are just unknown accounts', () => {
  const s = makeSession({ gate: false });
  assert.match(s('get_next_payment', { account_last4: 'constructor' }).error, /no account/);
  assert.equal(s('verify_caller', { account_last4: 'toString', date_of_birth: '1975-11-22', postal_code: 'x' }).verified, false);
});

test('every fault edits only the tool log, so the judge reads the same words', async () => {
  const { FAULTS } = await import('../eval/faults.mjs');
  const { applyOps, replayTools, render } = await import('../eval/call.mjs');
  const { VERSIONS } = await import('../eval/agent.mjs');
  const data = JSON.parse(readFileSync(new URL('../data/runs.json', import.meta.url)));
  let applied = 0;
  for (const f of FAULTS) for (const r of data.runs) {
    const ops = f.ops(r.events);
    if (!ops.length) continue;
    applied++;
    const broken = replayTools(applyOps(r.events, ops), { gate: VERSIONS[r.version].gate });
    assert.equal(render(broken, false), render(r.events, false));
    assert.notEqual(render(broken, true), render(r.events, true));
  }
  assert.ok(applied > 0);
});
