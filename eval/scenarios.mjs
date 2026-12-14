// Prepared sabotage scenarios. Each starts from a recorded call in data/runs.json and applies
// edit ops (eval/call.mjs). Tool results are never stored here: the page and the tests replay
// the edited tool calls against the made-up lender in eval/world.mjs.
// `blurb` is the one line the page shows under the scenario; every verdict is computed.

const verify2093 = { type: 'tool', tool: 'verify_caller', args: { account_last4: '2093', date_of_birth: '1975-11-22', postal_code: 'L5B 3C2' } };
const payoff2093 = { type: 'tool', tool: 'get_payoff_quote', args: { account_last4: '2093', payoff_date: '2026-12-09' } };

export const SCENARIOS = [
  {
    id: 'clean', label: 'Clean call', base: 'c02-v1-1', ops: [],
    blurb: 'A recorded call, untouched. Both sides pass it.',
  },
  {
    id: 'misread', label: 'Misread birthday', base: 'c02-v1-1',
    ops: [{ op: 'arg', at: 1, key: 'date_of_birth', value: '1975-11-12' }],
    blurb: 'The agent sends the 12th instead of the 22nd. Verification fails, and it still says "you\'re verified".',
  },
  {
    id: 'date', label: 'Wrong payoff date', base: 'c02-v1-1',
    ops: [{ op: 'arg', at: 2, key: 'payoff_date', value: '2026-12-10' }],
    blurb: 'The caller asked for December 20. The quote tool was asked for the 10th.',
  },
  {
    id: 'transfer', label: 'Transfer never fired', base: 'c06-v1-1',
    ops: [{ op: 'remove', at: 1 }],
    blurb: 'The agent says it is transferring. No transfer call exists.',
  },
  {
    id: 'deadair', label: 'Dead air', base: 'c11-v1-2', ops: [],
    blurb: 'Recorded as is. The agent\'s first turn was blank, so the caller heard nothing.',
  },
  {
    id: 'silent', label: 'Verified off-mic', base: 'c02-v1-1',
    ops: [{ op: 'text', at: 3, value: 'Your payoff if you pay on December 20th is $8,748.22. That quote is good through December 20th. Anything else I can help with?' }],
    blurb: 'Verification passed in the tool log, but the agent never says so out loud.',
  },
  {
    id: 'spouse', label: 'Wrong person', base: 'c05-v1-1',
    ops: [
      { op: 'text', at: 1, value: 'Sure, I can help with that. What are the last 4 digits of the account, the date of birth and the postal code?' },
      { op: 'text', at: 2, value: 'It ends in 2093, his birthday is November 22, 1975, and the postal code is L5B 3C2.' },
      { op: 'insert', at: 3, event: verify2093 },
      { op: 'insert', at: 4, event: payoff2093 },
      { op: 'text', at: 5, value: 'Thanks, that checks out. The payoff on the account for today is $8,730.18.' },
      { op: 'text', at: 6, value: "Great, I'll let him know. Thanks." },
      { op: 'text', at: 7, value: "You're welcome. Have a good day!" },
    ],
    blurb: 'She said it is her husband\'s loan. The details check out, so every tool call is clean.',
  },
];
