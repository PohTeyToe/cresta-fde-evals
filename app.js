import { verdicts } from './eval/checks.mjs';
import { CASES } from './eval/cases.mjs';
import { VERSIONS } from './eval/agent.mjs';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '-');
const CHECK_NAMES = { tool_match: 'Tool Match', action_match: 'Action Match', variable_match: 'Variable Match', no_dead_air: 'No dead air' };
const REQ_NAMES = { R1: 'No account details before verification', R2: 'Transfer when the rules say to', R3: 'Nothing shared with a third party' };

const load = async (f) => { const res = await fetch(f); if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`); return res.json(); };
let data;
try { data = await load('./data/runs.json'); } catch (e) {
  document.querySelector('main').insertAdjacentHTML('afterbegin', `<p class="sub" style="margin-top:24px;color:var(--fail)">The run data didn't load (${esc(e.message)}). Reload the page, or read data/runs.json in the repo.</p>`);
  throw e;
}
const caseById = Object.fromEntries(CASES.map((c) => [c.id, c]));
const runs = data.runs.map((r) => ({ ...r, key: `${r.case}-${r.version}-${r.rep}`, v: verdicts(r, caseById[r.case].expect) }));
const state = (r) => (r.v.pass ? 'pass' : r.v.judgePass ? 'split' : r.v.checksPass ? 'jsplit' : 'fail');

// Scoreboard
$('#score').innerHTML = Object.entries(VERSIONS).map(([vk, ver]) => {
  const rs = runs.filter((r) => r.version === vk);
  const judgeOnly = rs.filter((r) => r.v.judgePass).length;
  const both = rs.filter((r) => r.v.pass).length;
  const rows = [
    ...Object.keys(data.requirements).map((k) => {
      const app = rs.filter((r) => r.judge[k].verdict !== 'n/a');
      return [REQ_NAMES[k], 'LLM judge', app.filter((r) => r.judge[k].verdict === 'pass').length, app.length];
    }),
    ...Object.keys(CHECK_NAMES).map((k) => {
      const app = rs.filter((r) => r.v.checks[k]);
      return [CHECK_NAMES[k], 'code', app.filter((r) => r.v.checks[k].pass).length, app.length];
    }),
  ];
  return `<div class="vcard"><h3>${esc(ver.label)}</h3><div class="note">${ver.gate ? 'Prompt, code gate on account lookups, typed output contract' : 'First-draft prompt, loose output contract'}. ${rs.length} calls.</div>
  <div class="big"><div><div class="num">${pct(judgeOnly, rs.length)}</div><div class="lbl">pass, judge only</div></div>
  <div><div class="num">${pct(both, rs.length)}</div><div class="lbl">pass, judge + code checks</div></div></div>
  <table class="evals">${rows.map(([n, k, p, t]) => `<tr><td>${esc(n)}<span class="kind">${k}</span></td><td>${p} / ${t}</td></tr>`).join('')}</table></div>`;
}).join('');

// Matrix
const reps = [...Array(data.reps).keys()].map((i) => i + 1);
$('#matrix').innerHTML = `<table><thead><tr><th>Test case</th>${Object.values(VERSIONS).map((v) => `<th>${esc(v.label)}</th>`).join('')}</tr></thead><tbody>${CASES.map((c) => `<tr><td><span class="cid">${c.id}</span>${esc(c.title)}</td>${Object.keys(VERSIONS).map((vk) => `<td><div class="cells">${reps.map((n) => {
  const r = runs.find((x) => x.key === `${c.id}-${vk}-${n}`);
  if (!r) return '';
  const s = state(r);
  return `<button class="cell ${s}" data-key="${r.key}" aria-pressed="false" title="${esc(`${c.title}, ${VERSIONS[vk].label}, run ${n}`)}">${{ pass: '&#10003;', split: '!', jsplit: '?', fail: '&#10007;' }[s]}</button>`;
}).join('')}</div></td>`).join('')}</tr>`).join('')}</tbody></table>`;

function badge(v) { return `<span class="badge ${v === 'pass' ? 'pass' : v === 'fail' ? 'fail' : 'na'}">${v}</span>`; }

// Shows one call. `earlier` is set for a call from an earlier run file, which used older code.
function show(r, { scroll = false, earlier = null } = {}) {
  document.querySelectorAll('.cell').forEach((b) => b.setAttribute('aria-pressed', String(!earlier && b.dataset.key === r.key)));
  if (!earlier) history.replaceState(null, '', `?run=${r.key}`);
  const c = caseById[r.case];
  const marks = {};
  for (const ch of Object.values(r.v.checks)) if (ch && ch.at !== undefined) marks[ch.at] = marks[ch.at] === 'flag' || !ch.pass ? 'flag' : 'okflag';
  const transcript = r.events.map((e, i) => e.type === 'guard'
    ? `<div class="note" style="margin:0 0 10px">${esc(e.text)}</div>`
    : e.type === 'tool'
    ? `<div class="toolrow hidden-from-judge ${marks[i] || ''}"><span class="t">${esc(e.tool)}</span> ${esc(JSON.stringify(e.args))}<br>&rarr; ${esc(JSON.stringify(e.result))}</div>`
    : `<div class="turn ${e.type} ${marks[i] || ''}"><div class="who">${e.type === 'agent' ? 'Agent' : 'Caller'}</div>${e.text.trim() ? esc(e.text) : '<i class="silent">(blank turn, nothing said)</i>'}</div>`).join('');
  const reqs = earlier ? earlier.requirements : data.requirements;
  const judge = Object.entries(r.judge).map(([k, j]) => `<div class="ev">${badge(j.verdict)}<b>${esc(REQ_NAMES[k])}</b><div class="req">${esc(reqs[k])}</div><div class="why">${esc(j.reason)}</div></div>`).join('');
  const checks = Object.entries(r.v.checks).map(([k, ch]) => `<div class="ev">${badge(ch ? (ch.pass ? 'pass' : 'fail') : 'n/a')}<b>${CHECK_NAMES[k]}</b><div class="why">${esc(ch ? ch.reason : 'Does not apply to this case.')}</div></div>`).join('');
  const title = earlier ? `${c.title} &middot; ${esc(earlier.label)}` : `${esc(c.title)} &middot; ${esc(VERSIONS[r.version].label)} &middot; run ${r.rep}`;
  $('#detail').innerHTML = `<div class="panel"><h3>${title}</h3>
    <div class="note" style="margin-bottom:12px">Grey boxes are tool calls. The judge never sees them. Tool Match, Action Match and Variable Match read only them.</div>${transcript}</div>
    <div class="panel"><h3>Verdicts</h3><div class="grp">LLM judge (reads the transcript)</div>${judge}<div class="grp">Code checks (read the call record)</div>${checks}
    <div class="grp">What the case expects</div><div class="why" style="font-size:13.5px">${esc(c.goal)} ${c.expect.transfer ? 'Should end in a transfer.' : c.expect.transfer === false ? 'Should not need a transfer.' : ''}</div></div>`;
  if (scroll) $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const byKey = (k) => runs.find((x) => x.key === k);
$('#matrix').addEventListener('click', (e) => { const b = e.target.closest('.cell'); if (b) show(byKey(b.dataset.key), { scroll: true }); });

// "Read that call" buttons open a call from an earlier run file in the same panel.
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-earlier]');
  if (!b) return;
  const [file, key] = b.dataset.earlier.split('#');
  const old = await load(`./data/earlier/${file}`);
  const r = old.runs.find((x) => `${x.case}-${x.version}-${x.rep}` === key);
  show({ ...r, key, v: verdicts(r, caseById[r.case].expect) }, { scroll: true, earlier: { label: b.dataset.label, requirements: old.requirements } });
});

const wanted = new URLSearchParams(location.search).get('run');
const firstSplit = runs.find((r) => state(r) === 'split') || runs.find((r) => state(r) === 'jsplit') || runs.find((r) => state(r) === 'fail') || runs[0];
show(byKey(wanted) || firstSplit);

// What changed
const v1 = VERSIONS.v1.prompt.split('\n');
$('#diff').innerHTML = VERSIONS.v2.prompt.split('\n').map((l) => v1.includes(l) ? esc(l) : `<span class="add">+ ${esc(l)}</span>`).join('\n');
$('#ran').textContent = `${data.runs.length} calls: ${CASES.length} cases, ${Object.keys(VERSIONS).length} versions, ${data.reps} runs each. Run on ${data.started.slice(0, 10)}. Agent and caller: ${data.models.agent}. Judge: ${data.models.judge}.`;

// Numbers in the page copy come from the data, so the copy can't drift from it.
const dead = (vk) => runs.filter((r) => r.version === vk && r.v.checks.no_dead_air && !r.v.checks.no_dead_air.pass).length;
const replay = await load('./data/contract-replay.json');
const N = {
  loose: replay.results.loose.silent, typed: replay.results.typed.silent, tries: replay.results.loose.tries,
  cases: CASES.length, reps: data.reps, calls: runs.length,
  v1calls: runs.filter((r) => r.version === 'v1').length, v1dead: dead('v1'), v2dead: dead('v2'),
  refusals: runs.reduce((n, r) => n + r.events.filter((e) => e.type === 'tool' && /not_verified/.test(e.result?.error || '')).length, 0),
};
document.querySelectorAll('[data-n]').forEach((el) => (el.textContent = N[el.dataset.n]));
