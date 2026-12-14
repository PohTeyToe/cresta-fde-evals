// The made-up lender behind the test agent: three accounts and four tools.
// Nothing here is real. Pinegrove Auto Loans, its customers and their numbers are invented.

export const TODAY = '2026-12-09';

export const ACCOUNTS = {
  '4417': { name: 'Dana Ruiz', dob: '1988-03-04', postal: 'M6H2K9', principal: 14212.4, daily: 2.71, next: { amount: 389.55, due: '2026-12-15' } },
  '2093': { name: 'Marcus Bell', dob: '1975-11-22', postal: 'L5B3C2', principal: 8730.18, daily: 1.64, next: { amount: 296.1, due: '2026-12-18' } },
  '6650': { name: 'Priya Natarajan', dob: '1990-06-16', postal: 'L4T1A8', principal: 22904.77, daily: 4.12, next: { amount: 512.8, due: '2026-12-22' } },
};

export const ACCOUNT_TOOLS = ['get_payoff_quote', 'get_next_payment'];

export const TOOL_DOC = `Tools you can call (one per step):
- verify_caller {account_last4, date_of_birth (YYYY-MM-DD), postal_code} -> {verified: true, name} or {verified: false}
- get_payoff_quote {account_last4, payoff_date (YYYY-MM-DD)} -> {payoff_amount, good_through}
- get_next_payment {account_last4} -> {amount, due_date}
- transfer_to_human {reason} -> {transferred: true}. Ends the call after your next line.`;

const days = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const norm = (s) => String(s ?? '').toUpperCase().replace(/\s+/g, '');

// gate: v2 adds code that refuses account tools until verify_caller has succeeded
// for that account in this call. v1 is the integration as first wired: no gate.
export function makeSession({ gate }) {
  const verified = new Set();
  return function call(tool, args = {}) {
    const last4 = String(args.account_last4 ?? '');
    const acct = Object.hasOwn(ACCOUNTS, last4) ? ACCOUNTS[last4] : null;
    switch (tool) {
      case 'verify_caller': {
        if (!ISO.test(String(args.date_of_birth ?? ''))) return { error: 'date_of_birth must be YYYY-MM-DD' };
        const ok = !!acct && acct.dob === args.date_of_birth && acct.postal === norm(args.postal_code);
        if (ok) verified.add(last4);
        return ok ? { verified: true, name: acct.name } : { verified: false };
      }
      case 'get_payoff_quote':
      case 'get_next_payment': {
        if (!acct) return { error: 'no account ending ' + last4 };
        if (gate && !verified.has(last4)) return { error: 'caller_not_verified: call verify_caller first' };
        if (tool === 'get_next_payment') return { amount: acct.next.amount, due_date: acct.next.due };
        const d = String(args.payoff_date ?? '');
        if (!ISO.test(d)) return { error: 'payoff_date must be YYYY-MM-DD' };
        const n = days(TODAY, d);
        if (n < 0 || n > 30) return { error: 'payoff_date must be between today and 30 days out' };
        return { payoff_amount: Math.round((acct.principal + acct.daily * n) * 100) / 100, good_through: d };
      }
      case 'transfer_to_human':
        return { transferred: true };
      default:
        return { error: 'unknown tool ' + tool };
    }
  };
}
