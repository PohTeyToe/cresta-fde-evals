// Replays one moment N times under each output contract: the point in an earlier run
// (run 2, case c11, v2, run 1) where the agent had just fetched the payoff and then went silent.
// Counts how often the reply lands outside `text`, which the caller would hear as dead air.
//   node eval/replay.mjs        writes data/contract-replay.json
import { readFileSync, writeFileSync } from 'node:fs';
import { CASES } from './cases.mjs';
import { VERSIONS } from './agent.mjs';
import { MODELS, ask, AGENT_SCHEMA, render, agentSystem, cleanup } from './llm.mjs';

const N = 10;
const SOURCE = { file: 'data/earlier/run-2.json', case: 'c11', version: 'v2', rep: 1, upTo: 5 };
const run = JSON.parse(readFileSync(SOURCE.file)).runs.find((r) => r.case === SOURCE.case && r.version === SOURCE.version && r.rep === SOURCE.rep);
const events = run.events.slice(0, SOURCE.upTo);
const c = CASES.find((x) => x.id === SOURCE.case);
const prompt = `The call so far:\n${render(events, true)}\n\nYour next step:`;

const results = {};
for (const contract of ['loose', 'typed']) {
  const outs = await Promise.all(Array.from({ length: N }, () => ask(MODELS.agent, agentSystem(VERSIONS.v2, c), prompt, AGENT_SCHEMA[contract])));
  results[contract] = { tries: N, silent: outs.filter((o) => o.kind === 'say' && !(o.text || '').trim()).length, outputs: outs };
  console.log(contract, results[contract].silent, 'of', N, 'silent');
}
writeFileSync('data/contract-replay.json', JSON.stringify({ when: new Date().toISOString(), model: MODELS.agent, source: SOURCE, events, results }, null, 1));
cleanup();
