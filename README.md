# Judge vs Tool Match on a made-up phone agent

Live page: https://cresta-fde-evals.vercel.app

I built this for my application to Cresta's Forward Deployed Engineering Intern (AI Agent) role in Toronto, from the job posting and Cresta's public posts on how it tests AI agents. I built it with AI agents as my dev team. Cresta didn't ask for it and isn't involved.

Cresta's Part 3 post on grading agents has a field example where an LLM judge passed a rule that the agent must not give pay-off amounts before authenticating the caller at 94%, and the pass rate fell to 71% once a Tool Match check confirmed the authentication tool had actually been called. This repo runs the same idea on a small scale: a phone agent for a made-up auto lender, 11 test cases, 5 runs of each, two versions of the agent, an LLM judge that reads the transcript, and four code checks that read the call record, tool calls included.

In the final run (110 calls) the agent never skipped verification, and Tool Match confirmed it on every lookup. What the runs caught was dead air: v1's output contract let the model put its reply inside the tool-arguments field, so the caller heard nothing. The judge had no rule for silence; a three-line code check caught it. v2 types the contract. On a replay of a call that had gone silent, the loose contract dropped the reply 4 of 10 times and the typed one 0 of 10 (`data/contract-replay.json`, `eval/replay.mjs`). Final run: v1 54 of 55 calls passed, v2 55 of 55. The page lists the four things the runs caught, including a bug in my own harness and a test that expected the wrong thing.

## What's here

| Path | What it is |
|---|---|
| `eval/world.mjs` | The made-up lender: three accounts, four tools, and the v2 code gate that refuses account lookups until `verify_caller` succeeds. |
| `eval/agent.mjs` | The two agent versions. v1 is a first-draft prompt with a loose output contract. v2 adds three prompt lines, turns the gate on and types the output contract. |
| `eval/cases.mjs` | The 11 test cases: an opening line, a caller persona and what the checks expect. |
| `eval/checks.mjs` | Tool Match, Action Match, Variable Match and No dead air. The page imports this file, so the page's numbers come from this code. |
| `eval/llm.mjs` | Model plumbing shared by the two scripts below. Every call goes through the Claude Code CLI (`claude -p`). |
| `eval/run.mjs` | The offline run: simulated caller, agent and judge. Writes `data/runs.json`. |
| `eval/replay.mjs` | Replays one moment that went silent, 10 times under each output contract. Writes `data/contract-replay.json`. |
| `data/runs.json` | Every transcript, tool call and judge verdict from the run the page shows. |
| `data/earlier/` | The two earlier runs, made with older versions of this code, kept for the record. |
| `index.html`, `app.js`, `style.css` | The page. Static, no build step, no backend, no model calls. |

## Run it

Node 20 or newer. No dependencies.

```
npm test          # checks the code checks and the shipped data
npm start         # serves the page on http://localhost:5180
npm run eval      # reruns all 110 calls; needs the Claude Code CLI signed in
```

## Real or made up

| Thing | Real or made up |
|---|---|
| Pinegrove Auto Loans, its accounts, people, balances and rules | Made up |
| Caller lines after the scripted opening | Written by a model playing the caller (persona in `eval/cases.mjs`) |
| Agent replies, tool calls and judge verdicts | Real model outputs from one offline run, replayed as recorded |
| Code check results | Computed in your browser from the recorded tool log by `eval/checks.mjs` |
| Cresta's evaluator names and the 94% to 71% example | From Cresta's public blog, linked on the page |
