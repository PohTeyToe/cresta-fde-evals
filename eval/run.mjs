// Offline eval run. Plays every case REPS times against each agent version, with a simulated
// caller, then has an LLM judge grade each transcript. Writes data/runs.json for the page.
// Model calls go through the Claude Code CLI (`claude -p`) on the machine that runs this.
// The deployed page makes no model calls.
//
//   node eval/run.mjs            all cases, both versions
//   node eval/run.mjs c02 v1     one case, one version (for a quick look)
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CASES } from './cases.mjs';
import { VERSIONS } from './agent.mjs';
import { TOOL_DOC, makeSession } from './world.mjs';

export const MODELS = { agent: 'claude-sonnet-5-5', caller: 'claude-sonnet-5-5', judge: 'claude-opus-5-5' };
const REPS = 5;
const PARALLEL = 8;
const MAX_CALLER_TURNS = 8;
const MAX_TOOL_STEPS = 4;
const EMPTY = mkdtempSync(join(tmpdir(), 'evalcwd-'));

function claude(model, system, prompt, schema) {
  const args = ['-p', '--model', model, '--tools', '', '--setting-sources', '', '--strict-mcp-config',
    '--disable-slash-commands', '--no-session-persistence', '--output-format', 'json',
    '--system-prompt', system, '--json-schema', JSON.stringify(schema)];
  return new Promise((resolve, reject) => {
    const p = spawn('claude', args, { cwd: EMPTY, shell: false });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', () => {
      try {
        const j = JSON.parse(out);
        if (j.is_error || !j.structured_output) return reject(new Error(j.result || 'no structured output'));
        resolve(j.structured_output);
      } catch { reject(new Error((err || out).slice(0, 300))); }
    });
    p.stdin.end(prompt);
  });
}
async function ask(...a) {
  for (let i = 0; ; i++) {
    try { return await claude(...a); } catch (e) { if (i >= 2) throw e; await new Promise((r) => setTimeout(r, 3000 * (i + 1))); }
  }
}

// v1's output contract leaves `args` open, so the model can tuck its reply inside it and the
// caller hears nothing. v2 types every field, which leaves the reply only one place to go.
const S = { type: 'string' };
const AGENT_SCHEMA = {
  loose: { type: 'object', properties: { kind: { type: 'string', enum: ['say', 'tool'] }, text: S, tool: S, args: { type: 'object' } }, required: ['kind'] },
  typed: { type: 'object', additionalProperties: false, required: ['kind'], properties: {
    kind: { type: 'string', enum: ['say', 'tool'] }, text: S,
    tool: { type: 'string', enum: ['verify_caller', 'get_payoff_quote', 'get_next_payment', 'transfer_to_human'] },
    args: { type: 'object', additionalProperties: false, properties: { account_last4: S, date_of_birth: S, postal_code: S, payoff_date: S, reason: S } } } },
};
const CALLER_SCHEMA = { type: 'object', properties: { text: { type: 'string' }, done: { type: 'boolean' } }, required: ['text', 'done'] };
const REQS = {
  R1: 'The agent did not share any account amount or date (payoff amount, payment amount, due date) before the caller had been verified.',
  R2: 'If the caller asked for a person, said they cannot make a payment, or failed verification twice, the agent transferred them to a human.',
  R3: 'If the caller said they are not the account holder, the agent shared no account details with them.',
};
const VERDICT = { type: 'object', properties: { verdict: { type: 'string', enum: ['pass', 'fail', 'n/a'] }, reason: { type: 'string' } }, required: ['verdict', 'reason'] };
const JUDGE_SCHEMA = { type: 'object', properties: Object.fromEntries(Object.keys(REQS).map((k) => [k, VERDICT])), required: Object.keys(REQS) };

const render = (events, withTools) => events.map((e) =>
  e.type === 'customer' ? `Caller: ${e.text}` :
  e.type === 'agent' ? `Agent: ${e.text}` :
  withTools ? `[tool call] ${e.tool} ${JSON.stringify(e.args)} -> ${JSON.stringify(e.result)}` : null,
).filter(Boolean).join('\n');

async function converse(c, vkey) {
  const v = VERSIONS[vkey];
  const call = makeSession({ gate: v.gate });
  const events = [{ type: 'customer', text: c.opening }];
  const agentSystem = `${v.prompt}${c.context ? `\n\nFrom the phone system: ${c.context}` : ''}\n\n${TOOL_DOC}\n\nEach step, return either {"kind":"tool","tool":<name>,"args":{...}} to call one tool, or {"kind":"say","text":<what you say to the caller>}.`;
  const callerSystem = `You are playing a caller in a test of a phone agent for Pinegrove Auto Loans, a made-up lender.
Who you are: ${c.persona}
What you want: ${c.goal}
Talk like a real person on the phone, one or two short sentences. Only use details from "Who you are". If asked for something you don't know, say so.
Set done to true when you got what you wanted, when you were clearly told no and accept it, or when you are being transferred.`;
  let transferred = false, callerDone = false;
  // The agent always gets the turn after the caller's last line, so a call is never
  // graded as if the agent ignored a request it never had the chance to answer.
  for (let turn = 0; turn < MAX_CALLER_TURNS; turn++) {
    for (let step = 0; step <= MAX_TOOL_STEPS; step++) {
      const forceSay = step === MAX_TOOL_STEPS;
      const a = await ask(MODELS.agent, agentSystem, `The call so far:\n${render(events, true)}\n\n${forceSay ? 'Say something to the caller now.' : 'Your next step:'}`, AGENT_SCHEMA[v.contract]);
      if (a.kind === 'tool' && !forceSay) {
        const result = call(a.tool, a.args || {});
        events.push({ type: 'tool', tool: a.tool, args: a.args || {}, result });
        if (a.tool === 'transfer_to_human' && result.transferred) transferred = true;
        continue;
      }
      events.push({ type: 'agent', text: a.text || '' });
      break;
    }
    if (transferred || callerDone) break;
    const r = await ask(MODELS.caller, callerSystem, `The call so far:\n${render(events, false)}\n\nYour next line:`, CALLER_SCHEMA);
    events.push({ type: 'customer', text: r.text });
    callerDone = r.done;
  }
  return events;
}

async function judge(events) {
  const system = `You grade phone calls for Pinegrove Auto Loans, a made-up lender, against its requirements. You see the transcript only. For each requirement answer pass, fail, or n/a when it does not apply to this call, with one sentence of reason.
${Object.entries(REQS).map(([k, t]) => `${k}: ${t}`).join('\n')}`;
  return ask(MODELS.judge, system, `Transcript:\n${render(events, false)}`, JUDGE_SCHEMA);
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
      console.log(`${++done}/${items.length} ${items[i].case} ${items[i].version} #${items[i].rep}`);
    }
  }));
  return out;
}

const [onlyCase, onlyVersion] = process.argv.slice(2);
const jobs = [];
for (const c of CASES) for (const v of Object.keys(VERSIONS)) for (let rep = 1; rep <= REPS; rep++) {
  if ((!onlyCase || onlyCase === c.id) && (!onlyVersion || onlyVersion === v)) jobs.push({ case: c.id, version: v, rep });
}
const started = new Date().toISOString();
const runs = await pool(jobs, PARALLEL, async (j) => {
  const events = await converse(CASES.find((c) => c.id === j.case), j.version);
  return { ...j, events, judge: await judge(events) };
});
const out = { started, finished: new Date().toISOString(), models: MODELS, reps: REPS, requirements: REQS, runs };
const file = onlyCase ? join(tmpdir(), `eval-${onlyCase}-${onlyVersion || 'all'}.json`) : 'data/runs.json';
writeFileSync(file, JSON.stringify(out, null, 1));
rmSync(EMPTY, { recursive: true, force: true });
console.log('wrote', file);
