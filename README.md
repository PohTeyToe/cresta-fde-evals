# Judge vs tool log: break a phone-agent call

Live page: https://cresta-fde-evals.vercel.app

I built this for my application to Cresta's Forward Deployed Engineering Intern (AI Agent) role in Toronto, from the job posting and Cresta's public posts on how it tests AI agents. I built it with AI agents as my dev team. Cresta didn't ask for it and isn't involved.

Cresta's Part 3 post on grading agents has a field example where an LLM judge passed a rule (no pay-off amounts before authenticating the caller) 94% of the time, and the pass rate fell to 71% once a Tool Match check confirmed the authentication tool had actually been called. The page puts that gap in your hands. It shows one recorded call from a made-up auto lender as two lanes: what the caller hears, which is all the judge reads, and the agent's tool log, which the code checks read. Pick a sabotage, or edit any tool argument, reorder or delete a tool call, flip the v2 code gate or rewrite a line, and both verdicts recompute.

- Edit only the tool log and the judge's input is byte for byte the same, so the page shows the judge's recorded verdict for those exact words. The code checks run in your browser on the edited log, and the made-up lender's API answers the edited calls (`eval/world.mjs`).
- Change words the judge reads and the page says the judge was not rerun. There is no live model on the page.
- Seven prepared scenarios cover all sides: four the judge passes and a code check fails, one the code checks pass and the judge rightly fails (a non-holder gets the balance), one where the judge fails a call the tool log proves fine (verification done off-mic; the judge failed it in 2 of 3 runs), and a clean call.

Under the call, three of those faults run on every recorded call they fit (`eval/faults.mjs`): a misread birthday in verify_caller, a payoff quote asked for the wrong day, and a deleted transfer. That is 171 broken copies of 101 recorded calls. The words never change, so the judge passed all 171. The code checks failed 170. The one miss is a spouse call where the case sets no transfer expectation, so no check looks at transfers.

Below that is the offline run it came from: 11 test cases, 5 runs each, two agent versions, 110 calls. Each call was graded by an LLM judge that reads the transcript and four code checks that read the tool log. The agent never skipped verification. What the runs caught was dead air: v1's output contract let the model put its reply inside the tool-arguments field, so the caller heard nothing. The judge had no rule for silence; a three-line code check caught it. v2 types the contract. On a replay of a call that had gone silent, the loose contract dropped the reply 4 of 10 times and the typed one 0 of 10 (`data/contract-replay.json`). Final run: v1 54 of 55 calls passed, v2 55 of 55.

## What's here

| Path | What it is |
|---|---|
| `eval/world.mjs` | The made-up lender: three accounts, four tools, and the v2 code gate that refuses account lookups until `verify_caller` succeeds. |
| `eval/agent.mjs` | The two agent versions. v1 is a first-draft prompt with a loose output contract. v2 adds three prompt lines, turns the gate on and types the output contract. |
| `eval/cases.mjs` | The 11 test cases: an opening line, a caller persona and what the checks expect. |
| `eval/checks.mjs` | Tool Match (verified before any lookup, and every $ amount the agent said came from a verified lookup), Action Match, Variable Match and No dead air. Each passes only on positive evidence. The page imports this file, so the page's numbers come from this code. |
| `eval/faults.mjs` | The three tool-log faults the page runs over every recorded call. |
| `eval/call.mjs` | Browser-safe helpers: what the judge reads (`render`), replaying tool calls against the lender, and applying edits. |
| `eval/scenarios.mjs` | The seven prepared sabotage scenarios, as edits to recorded calls. |
| `eval/judge.mjs` | The judge's requirements and prompt, shared by the run and the scenario grading. |
| `eval/judge-scenarios.mjs` | Grades each scenario's transcript with the same judge, 3 times. Writes `data/scenario-judge.json`. |
| `eval/llm.mjs` | Model plumbing shared by the two scripts below. Every call goes through the Claude Code CLI (`claude -p`). |
| `eval/run.mjs` | The offline run: simulated caller, agent and judge. Writes `data/runs.json`. |
| `eval/replay.mjs` | Replays one moment that went silent, 10 times under each output contract. Writes `data/contract-replay.json`. |
| `data/runs.json` | Every transcript, tool call and judge verdict from the run the page shows. |
| `data/scenario-judge.json` | The judge's verdicts on each scenario's exact words, 3 runs each. |
| `data/earlier/` | The two earlier runs, made with older versions of this code, kept for the record. |
| `index.html`, `app.js`, `style.css` | The page. Static, no build step, no backend, no model calls. |

## Run it

Node 20 or newer. No dependencies.

```
npm test          # checks the code checks and the shipped data
npm start         # serves the page on http://localhost:5180
npm run eval      # reruns all 110 calls; needs the Claude Code CLI signed in
node eval/judge-scenarios.mjs   # regrades the scenarios; same CLI
```

## Real or made up

| Thing | Real or made up |
|---|---|
| Pinegrove Auto Loans, its accounts, people, balances and rules | Made up |
| Caller lines after the scripted opening | Written by a model playing the caller (persona in `eval/cases.mjs`) |
| Agent replies, tool calls and judge verdicts | Real model outputs from one offline run, replayed as recorded |
| Sabotage scenarios | My edits to recorded calls (`eval/scenarios.mjs`). Their judge verdicts are real model outputs on the edited words, 3 runs each |
| Judge verdict after you edit words | Not shown. The page has no live model, so it says the judge was not rerun |
| Tool results and code check results | Computed in your browser by `eval/world.mjs` and `eval/checks.mjs`, on the tool log as it stands |
| Cresta's evaluator names and the 94% to 71% example | From Cresta's public blog, linked on the page |
