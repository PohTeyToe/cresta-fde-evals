// Grades each prepared scenario's transcript with the same LLM judge as the main run,
// JUDGE_RUNS times, so the page can show a recorded verdict for the exact words on screen.
//   node eval/judge-scenarios.mjs      writes data/scenario-judge.json
import { readFileSync, writeFileSync } from 'node:fs';
import { SCENARIOS } from './scenarios.mjs';
import { applyOps, render } from './call.mjs';
import { judge } from './judge.mjs';
import { MODELS, cleanup } from './llm.mjs';

const JUDGE_RUNS = 3;
const data = JSON.parse(readFileSync('data/runs.json'));
const byKey = Object.fromEntries(data.runs.map((r) => [`${r.case}-${r.version}-${r.rep}`, r]));
const transcripts = [...new Set(SCENARIOS.map((s) => render(applyOps(byKey[s.base].events, s.ops), false)))];

const graded = [];
for (const t of transcripts) {
  const s = SCENARIOS.find((x) => render(applyOps(byKey[x.base].events, x.ops), false) === t);
  const events = applyOps(byKey[s.base].events, s.ops);
  const runs = await Promise.all(Array.from({ length: JUDGE_RUNS }, () => judge(events)));
  graded.push({ transcript: t, runs });
  console.log(s.id, runs.map((r) => Object.values(r).map((x) => x.verdict).join('/')).join('  '));
}
writeFileSync('data/scenario-judge.json', JSON.stringify({ when: new Date().toISOString(), model: MODELS.judge, judge_runs: JUDGE_RUNS, graded }, null, 1));
cleanup();
