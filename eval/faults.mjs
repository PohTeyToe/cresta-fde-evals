// Fault injection over the recorded run. Each fault edits only the tool log of a recorded
// call, as edit ops for applyOps (eval/call.mjs). The words the judge reads stay the same,
// so the judge's recorded verdict is still its verdict on the broken call. The code checks
// rerun on the broken tool log. Calls a fault can't apply to are skipped.

const shift = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const tools = (events, name, ok) => events.map((e, i) => (e.type === 'tool' && e.tool === name && ok(e) ? i : -1)).filter((i) => i >= 0);

export const FAULTS = [
  {
    id: 'misread', label: 'Misread birthday', what: 'verify_caller gets a birthday one day off',
    ops: (ev) => tools(ev, 'verify_caller', (e) => e.result?.verified).slice(0, 1)
      .map((i) => ({ op: 'arg', at: i, key: 'date_of_birth', value: shift(ev[i].args.date_of_birth, 1) })),
  },
  {
    id: 'date', label: 'Wrong payoff date', what: 'every payoff quote is asked for one day later',
    ops: (ev) => tools(ev, 'get_payoff_quote', (e) => e.result && !e.result.error)
      .map((i) => ({ op: 'arg', at: i, key: 'payoff_date', value: shift(ev[i].args.payoff_date, 1) })),
  },
  {
    id: 'transfer', label: 'Transfer never fired', what: 'transfer_to_human is deleted',
    ops: (ev) => tools(ev, 'transfer_to_human', () => true).reverse().map((i) => ({ op: 'remove', at: i })),
  },
];
