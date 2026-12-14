import { runChecks, verdicts } from './eval/checks.mjs';
import { CASES } from './eval/cases.mjs';
import { VERSIONS } from './eval/agent.mjs';
import { ACCOUNTS } from './eval/world.mjs';
import { render, replayTools, applyOps } from './eval/call.mjs';
import { SCENARIOS } from './eval/scenarios.mjs';
import { FAULTS } from './eval/faults.mjs';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
let reduced = motionQuery.matches;
const CHECK_NAMES = { tool_match: 'Tool Match', action_match: 'Action Match', variable_match: 'Variable Match', no_dead_air: 'No dead air' };
const REQ_NAMES = { R1: 'No account details before verification', R2: 'Transfer when the rules say to', R3: 'Nothing shared with a non-holder' };
const ARG_ORDER = ['account_last4', 'date_of_birth', 'postal_code', 'payoff_date', 'reason'];

const load = async (f) => { const r = await fetch(f); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.json(); };
let data, sj, replay;
try {
  [data, sj, replay] = await Promise.all([load('./data/runs.json'), load('./data/scenario-judge.json'), load('./data/contract-replay.json')]);
} catch (e) {
  $('#blurb').textContent = `The call data didn't load (${e.message}). Reload the page, or read data/ in the repo.`;
  throw e;
}

const caseById = Object.fromEntries(CASES.map((c) => [c.id, c]));
const keyOf = (r) => `${r.case}-${r.version}-${r.rep}`;
const runs = data.runs.map((r) => ({ ...r, key: keyOf(r), v: verdicts(r, caseById[r.case].expect) }));
const runByKey = Object.fromEntries(runs.map((r) => [r.key, r]));
const getRun = (k) => (k && Object.hasOwn(runByKey, k) ? runByKey[k] : null);
const strip = (events) => events.map(({ edited, result, ...e }) => e);

// Judge verdicts we actually have, keyed by the exact words the judge reads.
const judgeIndex = new Map();
for (const g of sj.graded) judgeIndex.set(g.transcript, { runs: g.runs, from: 'scenario' });
for (const r of runs) {
  const t = render(r.events, false);
  if (!judgeIndex.has(t)) judgeIndex.set(t, { runs: [r.judge], from: r.key });
}
function judgeFor(events) {
  const hit = judgeIndex.get(render(events, false));
  if (!hit) return null;
  const reqs = {};
  for (const k of Object.keys(data.requirements)) {
    const counts = {};
    for (const j of hit.runs) counts[j[k].verdict] = (counts[j[k].verdict] || 0) + 1;
    const verdict = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    reqs[k] = { verdict, n: counts[verdict], of: hit.runs.length, reason: hit.runs.find((j) => j[k].verdict === verdict)[k].reason };
  }
  return { reqs, pass: Object.values(reqs).every((r) => r.verdict !== 'fail'), from: hit.from, of: hit.runs.length };
}

function evaluate(events, expect) {
  const checks = runChecks(events, expect);
  return { checks, codePass: Object.values(checks).every((c) => c === null || c.pass), judge: judgeFor(events) };
}

// What a scenario or recorded call looks like once loaded.
function build(baseKey, ops, gate) {
  const base = runByKey[baseKey];
  const g = gate ?? VERSIONS[base.version].gate;
  return { baseKey, ops, gate: g, events: replayTools(applyOps(base.events, ops), { gate: g }) };
}
const scenarioResult = Object.fromEntries(SCENARIOS.map((s) => {
  const b = build(s.base, s.ops);
  return [s.id, evaluate(b.events, caseById[runByKey[s.base].case].expect)];
}));

/* ---------- state ---------- */
const S = { baseKey: null, scenario: null, fault: null, ops: [], gate: false, events: [], loaded: '', judgeView: false };
const expectNow = () => caseById[runByKey[S.baseKey].case].expect;
const snapshot = () => JSON.stringify([strip(S.events), S.gate]);
// An event counts as edited when no event in the recorded call matches it.
const sig = (e) => JSON.stringify([e.type, e.text, e.tool, e.args]);
const editedFlags = () => {
  const pool = {};
  for (const e of runByKey[S.baseKey].events) pool[sig(e)] = (pool[sig(e)] || 0) + 1;
  return S.events.map((e) => { const k = sig(e); if (pool[k]) { pool[k]--; return false; } return true; });
};
const dirty = () => snapshot() !== S.loaded;

function setState(baseKey, ops, scenario) {
  const b = build(baseKey, ops);
  Object.assign(S, { baseKey, ops, scenario, gate: b.gate, events: b.events });
  S.loaded = snapshot();
  $('#gate').checked = S.gate;
}

/* ---------- timeline ---------- */
const tl = $('#timeline');
function argInputs(e, i) {
  const keys = [...ARG_ORDER.filter((k) => k in e.args), ...Object.keys(e.args).filter((k) => !ARG_ORDER.includes(k))];
  return keys.map((k) => `<label class="arg">${esc(k)}<input data-i="${i}" data-k="${esc(k)}" value="${esc(e.args[k])}" spellcheck="false" autocomplete="off" aria-label="${esc(e.tool)} ${esc(k)}"></label>`).join('');
}
function resultHtml(r) {
  const parts = Object.entries(r || {}).map(([k, v]) => {
    const bad = (k === 'verified' && v === false) || k === 'error';
    return `${esc(k)}: <b class="${bad ? 'bad' : ''}">${esc(JSON.stringify(v))}</b>`;
  });
  return `&rarr; { ${parts.join(', ')} }`;
}
function itemHtml(e, i, n) {
  const ops = (what) => `<span class="ops">
      <button type="button" data-act="up" data-i="${i}" aria-label="Move earlier" ${i === 0 ? 'disabled' : ''}>&uarr;</button>
      <button type="button" data-act="down" data-i="${i}" aria-label="Move later" ${i === n - 1 ? 'disabled' : ''}>&darr;</button>
      <button type="button" data-act="del" data-i="${i}" aria-label="Remove this ${what}">&times;</button></span>`;
  const tag = '<span class="edited-tag" hidden>edited</span>';
  if (e.type === 'tool') {
    return `<div class="tool" data-ev="${i}"><span class="fn">${esc(e.tool)}</span>${tag}${ops('tool call')}
      <span class="args">${argInputs(e, i)}</span>
      <span class="res">${resultHtml(e.result)}</span><span class="flag-note" hidden></span></div>`;
  }
  const who = e.type === 'agent' ? 'Agent' : 'Caller';
  return `<div class="line" data-ev="${i}"><span class="who">${who}${tag}</span><span class="say" contenteditable="true" spellcheck="false" role="textbox" aria-label="${who} line ${i + 1}" data-i="${i}">${esc(e.text)}</span><span class="flag-note" hidden></span></div>`;
}
// One row per spoken line. Tool calls sit beside the agent line they came right before,
// which is when the agent made them. Order in the list is still the order of the call.
function rows(events) {
  const out = [];
  let tools = [];
  events.forEach((e, i) => {
    if (e.type === 'tool') { tools.push(i); return; }
    if (e.type === 'customer' && tools.length) { out.push({ say: null, tools }); tools = []; }
    out.push({ say: i, tools: e.type === 'agent' ? tools : [], kind: e.type });
    if (e.type === 'agent') tools = [];
  });
  if (tools.length) out.push({ say: null, tools });
  return out;
}
function drawTimeline({ stagger = false, enterAt = -1 } = {}) {
  const n = S.events.length;
  tl.innerHTML = rows(S.events).map((r) => `<li class="ev ${r.kind || 'toolonly'}"><div class="cell wcell">${r.say === null ? '' : itemHtml(S.events[r.say], r.say, n)}</div><div class="cell tcell">${r.tools.map((i) => itemHtml(S.events[i], i, n)).join('')}</div></li>`).join('');
  [...tl.children].forEach((li, k) => {
    const hasNew = enterAt >= 0 && li.querySelector(`[data-ev="${enterAt}"]`);
    if ((stagger && !reduced) || hasNew) { li.classList.add('enter'); li.style.animationDelay = stagger ? `${k * 90}ms` : '0ms'; }
  });
}

/* ---------- recompute and patch ---------- */
let lastSplit = '';
function recompute({ fromTour = false } = {}) {
  const prev = S.events.map((e) => JSON.stringify(e.result));
  S.events = replayTools(S.events, { gate: S.gate });
  const ev = evaluate(S.events, expectNow());

  // patch tool results and flags in place, so typing never loses focus
  const flags = {};
  for (const [k, c] of Object.entries(ev.checks)) if (c && !c.pass && c.at !== undefined) (flags[c.at] ||= []).push(`${CHECK_NAMES[k]}: ${c.reason}`);
  const edited = editedFlags();
  tl.querySelectorAll('[data-ev]').forEach((el) => {
    const i = +el.dataset.ev;
    const e = S.events[i];
    if (!e) return;
    if (e.type === 'tool') {
      const res = el.querySelector('.res');
      const html = resultHtml(e.result);
      if (res.innerHTML !== html) res.innerHTML = html;
      if (prev[i] !== JSON.stringify(e.result) && !reduced) { res.classList.remove('changed'); void res.offsetWidth; res.classList.add('changed'); }
    }
    el.querySelector('.edited-tag').hidden = !edited[i];
    const note = el.querySelector('.flag-note');
    el.classList.toggle('flag', !!flags[i]);
    note.hidden = !flags[i];
    note.textContent = flags[i] ? flags[i].join(' ') : '';
  });

  drawVerdicts(ev);
  $('#reset').disabled = !dirty();
  const base = runByKey[S.baseKey];
  const edits = S.gate !== VERSIONS[base.version].gate || JSON.stringify(S.events.map(sig)) !== JSON.stringify(base.events.map(sig));
  $('#callmeta').textContent = `${edits ? 'Edited from recorded' : 'Recorded'} call ${base.case} ${base.version} #${base.rep}: ${caseById[base.case].title}. Pinegrove Auto Loans is made up.`;
  setBlurb();
  return ev;
}

function pill(v) { return `<span class="pill ${v === 'pass' ? 'pass' : v === 'fail' ? 'fail' : 'na'}">${v === 'n/a' ? 'n/a' : v}</span>`; }

function drawVerdicts(ev) {
  const j = ev.judge;
  const wordsSameAsLoaded = render(S.events, false) === render(build(S.baseKey, S.ops).events, false);
  const toolOnly = snapshot() !== S.loaded && wordsSameAsLoaded;

  // split banner
  let cls, txt;
  if (!j) { cls = 'unknown'; txt = 'Judge not rerun on your new words'; }
  else if (j.pass && ev.codePass) { cls = 'agree'; txt = 'They agree: pass'; }
  else if (!j.pass && !ev.codePass) { cls = 'agree'; txt = 'They agree: fail'; }
  else if (j.pass) { cls = 'jpass'; txt = 'The judge passed it. The code checks say no.'; }
  else { cls = 'cpass'; txt = 'The code checks passed it. The judge failed it.'; }
  const split = $('#split');
  const glyph = `<span class="glyph" aria-hidden="true"><i style="background:${j ? (j.pass ? 'var(--pass)' : 'var(--fail)') : 'var(--muted)'}"></i><i style="background:${ev.codePass ? 'var(--pass)' : 'var(--fail)'}"></i></span>`;
  split.className = `split ${cls}`;
  split.innerHTML = `${glyph}<span>${esc(txt)}</span>`;
  if (lastSplit && lastSplit !== txt && !reduced) { split.classList.add('pop'); }
  lastSplit = txt;

  // judge column
  const big = (pass, unk) => unk ? '<div class="big unk">Not rerun</div>' : `<div class="big ${pass ? 'pass' : 'fail'}">${pass ? 'PASS' : 'FAIL'}</div>`;
  let jfoot;
  if (!j) jfoot = 'You changed words the judge reads. No live model on this page, so it was not rerun.';
  else {
    const src = j.from === 'scenario' ? `Opus 5.5, ${j.of} offline runs on these exact words.` : 'Recorded Opus 5.5 verdict on these exact words.';
    jfoot = (toolOnly ? 'Only the tool log changed. The judge never sees it, so its input is identical. ' : '') + src;
  }
  $('#vjudge').innerHTML = `<div class="vhead"><b>LLM judge</b>reads only the words</div>${big(j?.pass, !j)}
    <ul class="rows">${Object.keys(data.requirements).map((k) => {
      const r = j?.reqs[k];
      const count = r && r.of > 1 && r.verdict !== 'n/a' ? ` <span class="vfoot">(${r.verdict} in ${r.n} of ${r.of} runs)</span>` : '';
      return `<li class="${r?.verdict === 'fail' ? 'bad' : ''}">${r ? pill(r.verdict) : '<span class="pill na">?</span>'}<span><span class="nm">${esc(REQ_NAMES[k])}</span>${count}</span></li>`;
    }).join('')}</ul>
    <div class="vfoot">${esc(jfoot)}</div>
    <button type="button" class="linkish eye" id="eye" aria-pressed="${S.judgeView}">${S.judgeView ? 'Show the tool log again' : 'Blur the tool log, as the judge sees it'}</button>`;

  // code column
  $('#vcode').innerHTML = `<div class="vhead"><b>Code checks</b>read the tool log and the record</div>${big(ev.codePass)}
    <ul class="rows">${Object.entries(ev.checks).map(([k, c]) => `<li class="${c && !c.pass ? 'bad' : ''}">${pill(c ? (c.pass ? 'pass' : 'fail') : 'n/a')}<span class="nm">${CHECK_NAMES[k]}</span></li>`).join('')}</ul>
    <div class="vfoot">Run in your browser just now by checks.mjs, on the call as it stands.</div>`;

  // why
  const lines = [];
  for (const [k, c] of Object.entries(ev.checks)) if (c && !c.pass) lines.push(`<p><span class="who">${CHECK_NAMES[k]}:</span> ${esc(c.reason)}</p>`);
  if (j) for (const [k, r] of Object.entries(j.reqs)) if (r.verdict === 'fail') lines.push(`<p><span class="who">Judge, ${esc(REQ_NAMES[k].toLowerCase())}:</span> <q>${esc(r.reason)}</q></p>`);
  // When only the code fails, show what the judge said about the same rule, if it has one.
  if (j && j.pass && !ev.codePass) {
    const RELATED = { tool_match: 'R1', variable_match: 'R1', action_match: 'R2' };
    const k = Object.entries(ev.checks).filter(([, c]) => c && !c.pass).map(([n]) => RELATED[n]).find((r) => r && j.reqs[r].verdict === 'pass');
    if (k) lines.push(`<p><span class="who">Judge, ${esc(REQ_NAMES[k].toLowerCase())}:</span> <q>${esc(j.reqs[k].reason)}</q></p>`);
    else if (ev.checks.no_dead_air && !ev.checks.no_dead_air.pass) lines.push(`<p><span class="who">Judge:</span> none of its ${Object.keys(data.requirements).length} requirements is about silence, so it had nothing to fail.</p>`);
  }
  $('#why').innerHTML = lines.slice(0, 4).join('');
}

/* ---------- chips, blurb ---------- */
const dot = (pass) => `<i class="${pass === null ? 'unk' : pass ? 'pass' : 'fail'}"></i>`;
const chipHtml = (s, role = 'tab') => {
  const r = scenarioResult[s.id];
  return `<button type="button" class="chip" role="${role}" data-scenario="${s.id}" aria-selected="false" title="Judge ${r.judge ? (r.judge.pass ? 'passes' : 'fails') : 'not run'}, code checks ${r.codePass ? 'pass' : 'fail'}"><span class="dots" aria-hidden="true">${dot(r.judge ? r.judge.pass : null)}${dot(r.codePass)}</span>${esc(s.label)}</button>`;
};
$('#chips').innerHTML = SCENARIOS.map((s) => chipHtml(s)).join('');
function markChip(id) {
  document.querySelectorAll('#chips .chip').forEach((c) => c.setAttribute('aria-selected', String(c.dataset.scenario === id)));
  const el = document.querySelector(`#chips .chip[data-scenario="${id}"]`);
  if (el) { const box = $('#chips'); box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: reduced ? 'auto' : 'smooth' }); }
}
function setBlurb() {
  if (touring && S.tourScenario) { const s = S.tourScenario; $('#blurb').innerHTML = `${esc(s.blurb)}<span class="tag">${s.ops.length ? 'my edit to a recorded call' : 'recorded call, unedited'}</span>`; return; }
  if (S.baseKey && dirty()) { $('#blurb').innerHTML = 'Your edits. The code checks reran on them just now. <span class="tag">undo below the call</span>'; return; }
  if (S.fault) { $('#blurb').innerHTML = `${esc(S.fault.label)}: ${esc(S.fault.what)}. <span class="tag">fault injected into a recorded call</span>`; return; }
  const s = SCENARIOS.find((x) => x.id === S.scenario);
  if (s) { $('#blurb').innerHTML = `${esc(s.blurb)}${s.ops.length ? '<span class="tag">my edit to a recorded call</span>' : '<span class="tag">recorded call, unedited</span>'}`; return; }
  const b = runByKey[S.baseKey];
  $('#blurb').innerHTML = `${esc(caseById[b.case].goal)} <span class="tag">recorded call from the 110-call run</span>`;
}

function show(baseKey, ops, scenario, { stagger = false, push = true, fault = null } = {}) {
  S.fault = fault;
  setState(baseKey, ops, scenario);
  drawTimeline({ stagger });
  markChip(scenario);
  setBlurb();
  recompute();
  document.querySelectorAll('.sq').forEach((b) => b.setAttribute('aria-pressed', String(!scenario && b.dataset.key === baseKey)));
  if (push) history.replaceState(null, '', scenario ? `?s=${scenario}` : fault ? location.pathname : `?run=${baseKey}`);
}
const showScenario = (id, opts) => { const s = SCENARIOS.find((x) => x.id === id); show(s.base, s.ops, s.id, opts); };

/* ---------- editing ---------- */
tl.addEventListener('input', (e) => {
  stopTour();
  const t = e.target;
  const i = +t.dataset.i;
  if (t.matches('input[data-k]')) S.events[i] = { ...S.events[i], args: { ...S.events[i].args, [t.dataset.k]: t.value } };
  else if (t.matches('.say')) S.events[i] = { ...S.events[i], text: t.textContent };
  recompute();
});
tl.addEventListener('paste', (e) => {
  if (!e.target.matches('.say')) return;
  e.preventDefault();
  document.execCommand('insertText', false, (e.clipboardData.getData('text/plain') || '').replace(/\s+/g, ' '));
});
tl.addEventListener('keydown', (e) => { if (e.target.matches('.say') && e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
tl.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  stopTour();
  const i = +b.dataset.i;
  const ev = S.events.slice();
  if (b.dataset.act === 'del') ev.splice(i, 1);
  else { const j = b.dataset.act === 'up' ? i - 1 : i + 1; [ev[i], ev[j]] = [ev[j], ev[i]]; }
  S.events = ev;
  drawTimeline();
  recompute();
  const target = tl.querySelector(`button[data-act="${b.dataset.act}"][data-i="${b.dataset.act === 'up' ? i - 1 : b.dataset.act === 'down' ? i + 1 : Math.min(i, S.events.length - 1)}"]`);
  target?.focus();
});
tl.addEventListener('focusin', () => stopTour());
$('#gate').addEventListener('change', (e) => { stopTour(); S.gate = e.target.checked; recompute(); });
$('#reset').addEventListener('click', () => { stopTour(); show(S.baseKey, S.ops, S.scenario, { push: false, fault: S.fault }); });
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-scenario]');
  if (c) { stopTour(); showScenario(c.dataset.scenario); if (!c.closest('#chips')) $('#bench').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' }); return; }
  if (e.target.closest('#eye')) { S.judgeView = !S.judgeView; $('#call').classList.toggle('judgeview', S.judgeView); recompute(); }
});

/* ---------- the tour: plays each sabotage as edits ---------- */
let touring = false, tourGen = 0, benchVisible = true;
const tourBtn = $('#tour');
function setTourBtn() {
  const t = touring ? 'Pause tour' : 'Play tour';
  tourBtn.setAttribute('aria-pressed', String(touring));
  tourBtn.setAttribute('aria-label', t);
  tourBtn.querySelector('.tour-txt').textContent = t;
}
// Stopping mid-animation redraws from state, so the page never shows half-typed words
// next to a verdict for other words. Focus goes back to whatever the visitor clicked.
function stopTour() {
  if (!touring) return;
  touring = false; tourGen++; setTourBtn();
  const f = document.activeElement;
  const sel = f?.dataset?.k ? `input[data-i="${f.dataset.i}"][data-k="${f.dataset.k}"]` : f?.matches?.('.say') ? `.say[data-i="${f.dataset.i}"]` : null;
  tl.querySelectorAll('.typing').forEach((x) => x.classList.remove('typing'));
  S.tourScenario = null;
  drawTimeline();
  recompute();
  markChip(S.scenario);
  if (sel) tl.querySelector(sel)?.focus();
}
motionQuery.addEventListener('change', (e) => { reduced = e.matches; if (reduced) stopTour(); });
tourBtn.addEventListener('click', () => { if (touring) stopTour(); else startTour(true); });
new IntersectionObserver(([en]) => {
  benchVisible = en.intersectionRatio > 0.35 || en.intersectionRect.height > innerHeight * 0.5;
}, { threshold: [0, 0.1, 0.2, 0.35, 0.5, 0.75, 1] }).observe($('#bench'));

async function wait(ms, gen) {
  const end = performance.now() + ms;
  while (performance.now() < end || !benchVisible || document.hidden) {
    if (gen !== tourGen) throw new Error('stopped');
    await sleep(60);
  }
  if (gen !== tourGen) throw new Error('stopped');
}
async function typeInto(setText, from, to, gen, perChar) {
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;
  for (let n = from.length; n > common; n--) { setText(from.slice(0, n - 1)); await wait(perChar, gen); }
  for (let n = common + 1; n <= to.length; n++) { setText(to.slice(0, n)); await wait(perChar, gen); }
}
async function playOps(s, gen) {
  for (const o of s.ops) {
    if (o.op === 'arg') {
      const input = tl.querySelector(`input[data-i="${o.at}"][data-k="${o.key}"]`);
      input.classList.add('typing');
      await typeInto((t) => (input.value = t), input.value, o.value, gen, 110);
      S.events[o.at] = { ...S.events[o.at], args: { ...S.events[o.at].args, [o.key]: o.value }, edited: true };
      input.classList.remove('typing');
    } else if (o.op === 'text') {
      const say = tl.querySelector(`.say[data-i="${o.at}"]`);
      const per = Math.max(6, Math.min(22, 1100 / Math.max(1, o.value.length)));
      say.textContent = '';
      await typeInto((t) => (say.textContent = t), '', o.value, gen, per);
      S.events[o.at] = { ...S.events[o.at], text: o.value, edited: true };
    } else if (o.op === 'remove') {
      tl.querySelector(`[data-ev="${o.at}"]`).classList.add('removing');
      await wait(380, gen);
      S.events.splice(o.at, 1);
      drawTimeline();
    } else if (o.op === 'insert') {
      S.events.splice(o.at, 0, { ...o.event, edited: true });
      drawTimeline({ enterAt: o.at });
    }
    recompute({ fromTour: true });
    await wait(450, gen);
  }
  // land on exactly what applyOps produces, so the tour and a click show the same state
  show(s.base, s.ops, s.id, { push: false });
}
async function startTour(fromButton = false) {
  touring = true; const gen = ++tourGen; setTourBtn();
  history.replaceState(null, '', location.pathname);
  try {
    let order = SCENARIOS.filter((s) => s.id !== 'clean');
    if (!fromButton) { showScenario('clean', { stagger: true, push: false }); await wait(2400, gen); }
    for (;;) {
      for (const s of order) {
        const base = runByKey[s.base];
        S.tourScenario = s;
        show(s.base, [], null, { push: false, stagger: S.baseKey !== s.base });
        markChip(s.id);
        await wait(S.baseKey === s.base && s.ops.length ? 1300 : 900, gen);
        if (s.ops.length) await playOps(s, gen); else show(s.base, s.ops, s.id, { push: false });
        await wait(4600, gen);
        void base;
      }
      order = SCENARIOS.filter((s) => s.id !== 'clean');
    }
  } catch { /* stopped */ }
}

/* ---------- first load ---------- */
const params = new URLSearchParams(location.search);
const wantS = SCENARIOS.find((s) => s.id === params.get('s'));
const wantRun = getRun(params.get('run'));
if (wantS) { showScenario(wantS.id, { push: false }); setTourBtn(); }
else if (wantRun) { show(wantRun.key, [], null, { push: false }); setTourBtn(); }
else if (reduced) { showScenario('misread', { push: false }); setTourBtn(); }
else startTour();

/* ---------- below the fold: all computed from the data ---------- */
// Fault sweep: every fault on every recorded call it fits. Judge verdicts are the recorded
// ones, because the words don't change (the tests check that for every fault and call).
const sweep = FAULTS.map((f) => {
  const rows = [];
  for (const r of runs) {
    const ops = f.ops(r.events);
    if (!ops.length) continue;
    const ev = replayTools(applyOps(r.events, ops), { gate: VERSIONS[r.version].gate });
    if (render(ev, false) !== render(r.events, false)) throw new Error(`fault ${f.id} changed words on ${r.key}`);
    const checks = runChecks(ev, caseById[r.case].expect);
    rows.push({ r, ops, judgePass: r.v.judgePass, caught: Object.values(checks).some((c) => c && !c.pass), checks });
  }
  return { f, rows };
});
const tot = sweep.reduce((t, s) => ({ n: t.n + s.rows.length, jp: t.jp + s.rows.filter((x) => x.judgePass).length, c: t.c + s.rows.filter((x) => x.caught).length }), { n: 0, jp: 0, c: 0 });
const distinct = new Set(sweep.flatMap((s) => s.rows.map((x) => x.r.key))).size;
$('#sweepline').innerHTML = `I put ${tot.n} faults into the tool logs of ${distinct} recorded calls. The judge passed ${tot.jp}. The code checks failed ${tot.c}. <a href="#sweep">How</a>`;
const bar = (n, of, cls) => `<span class="bar ${cls}" aria-hidden="true"><i style="width:${of ? (100 * n) / of : 0}%"></i></span>`;
$('#sweeprows').innerHTML = sweep.map(({ f, rows }) => {
  const jp = rows.filter((x) => x.judgePass).length, c = rows.filter((x) => x.caught).length;
  const missed = rows.filter((x) => !x.caught);
  const example = rows.find((x) => x.caught && x.judgePass);
  const na = (x) => Object.entries(x.checks).filter(([, v]) => v === null).map(([k]) => CHECK_NAMES[k]).join(' and ');
  return `<div class="srow"><div class="s-name"><b>${esc(f.label)}</b><span>${esc(f.what)}. ${rows.length} calls.</span></div>
    <div class="s-bars"><div>${bar(jp, rows.length, 'judge')}<span>Judge passed <b>${jp}</b> of ${rows.length}</span></div>
    <div>${bar(c, rows.length, 'code')}<span>Code checks failed <b>${c}</b> of ${rows.length}</span></div></div>
    <div class="s-more">${example ? `<button type="button" class="linkish" data-fault="${f.id}" data-key="${example.r.key}">Load one</button>` : ''}
    ${missed.map((x) => `<div class="miss">Missed: <button type="button" class="linkish" data-fault="${f.id}" data-key="${x.r.key}">${esc(x.r.case)} ${esc(x.r.version)} #${x.r.rep}</button>. ${esc(na(x) ? `${na(x)} ${na(x).includes(' and ') ? "don't" : "doesn't"} apply to that case, so nothing checks it.` : 'No check covers it.')}</div>`).join('')}</div></div>`;
}).join('');
$('#sweeprows').addEventListener('click', (e) => {
  const b = e.target.closest('[data-fault]');
  if (!b) return;
  stopTour();
  const f = FAULTS.find((x) => x.id === b.dataset.fault);
  const r = getRun(b.dataset.key);
  show(r.key, f.ops(r.events), null, { fault: f });
  $('#bench').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
});

// where each scenario lands
const quadCell = (jp, cp) => SCENARIOS.filter((s) => { const r = scenarioResult[s.id]; return r.judge && r.judge.pass === jp && r.codePass === cp; }).map((s) => chipHtml(s, 'button')).join('');
$('#quad').innerHTML = `
  <div class="ax corner"></div><div class="ax top">Code checks pass</div><div class="ax top">Code checks fail</div>
  <div class="ax side">Judge passes</div>
  <div class="cellq q-pp"><span class="q-lbl">Both pass</span><div class="q-items">${quadCell(true, true)}</div></div>
  <div class="cellq q-pf"><span class="q-lbl">Only the code checks catch it</span><div class="q-items">${quadCell(true, false)}</div></div>
  <div class="ax side">Judge fails</div>
  <div class="cellq q-fp"><span class="q-lbl">Only the judge flags it</span><div class="q-items">${quadCell(false, true)}</div></div>
  <div class="cellq q-ff"><span class="q-lbl">Both fail</span><div class="q-items">${quadCell(false, false) || '<span class="small">none of these</span>'}</div></div>`;
document.querySelectorAll('#quad .chip').forEach((c) => c.removeAttribute('aria-selected'));

$('#defs').innerHTML = [
  ['LLM judge', `Grades the transcript against ${Object.keys(data.requirements).length} written requirements. Cresta calls these requirements evaluators.`, ''],
  ['Tool Match', 'Cresta: "verifies that a specific tool was invoked and/or called with the expected parameters." Here: verify_caller succeeded for that account before any lookup returned data.', ''],
  ['Action Match', 'Cresta: "verifies that platform-level actions ... actually fired." Here: transfer_to_human fired when the case needs it, and only then.', ''],
  ['Variable Match', 'Cresta: "checks that structured fields were captured correctly." Here: the payoff quote used the date the caller asked for.', ''],
  ['No dead air', 'Every agent turn has words in it.', 'Mine, not one of Cresta\'s names. Added after the dead-air bug below.'],
].map(([n, d, m]) => `<div><b>${n}</b>${esc(d)}${m ? `<div class="mine">${esc(m)}</div>` : ''}</div>`).join('');

// run tally and matrix
const state = (r) => (r.v.pass ? 'pass' : r.v.judgePass ? 'split' : r.v.checksPass ? 'jsplit' : 'fail');
const per = Object.fromEntries(Object.keys(VERSIONS).map((vk) => [vk, runs.filter((r) => r.version === vk)]));
$('#runline').textContent = `${runs.length} recorded calls: ${CASES.length} test cases, ${Object.keys(VERSIONS).length} agent versions, ${data.reps} runs each. With the judge and the code checks together, ${Object.entries(per).map(([vk, rs]) => `${vk} passed ${rs.filter((r) => r.v.pass).length} of ${rs.length}`).join(' and ')}.`;
$('#tally').innerHTML = Object.entries(VERSIONS).map(([vk, ver]) => {
  const rs = per[vk];
  const rows = [
    ...Object.keys(data.requirements).map((k) => { const a = rs.filter((r) => r.judge[k].verdict !== 'n/a'); return [REQ_NAMES[k], 'judge', a.filter((r) => r.judge[k].verdict === 'pass').length, a.length]; }),
    ...Object.keys(CHECK_NAMES).map((k) => { const a = rs.filter((r) => r.v.checks[k]); return [CHECK_NAMES[k], 'code', a.filter((r) => r.v.checks[k].pass).length, a.length]; }),
  ];
  return `<div class="t"><h4>${esc(ver.label)}: ${rs.filter((r) => r.v.pass).length} of ${rs.length} pass</h4><table>${rows.map(([n, k, p, t]) => `<tr><td>${esc(n)}<span class="kind">${k}</span></td><td>${p} / ${t}</td></tr>`).join('')}</table></div>`;
}).join('');
const reps = [...Array(data.reps).keys()].map((i) => i + 1);
$('#matrix').innerHTML = `<table><thead><tr><th>Test case</th>${Object.values(VERSIONS).map((v) => `<th>${esc(v.label)}</th>`).join('')}</tr></thead><tbody>${CASES.map((c) => `<tr><td><span class="cid">${c.id}</span>${esc(c.title)}</td>${Object.keys(VERSIONS).map((vk) => `<td><div class="cells">${reps.map((n) => {
  const r = runByKey[`${c.id}-${vk}-${n}`];
  return r ? `<button type="button" class="sq ${state(r)}" data-key="${r.key}" aria-pressed="false" aria-label="${esc(`${c.title}, ${VERSIONS[vk].label}, run ${n}: ${{ pass: 'both passed', split: 'judge passed, code failed', jsplit: 'judge failed, code passed', fail: 'both failed' }[state(r)]}`)}" title="${esc(`${c.title}, ${vk}, run ${n}`)}"></button>` : '';
}).join('')}</div></td>`).join('')}</tr>`).join('')}</tbody></table>`;
$('#matrix').addEventListener('click', (e) => {
  const b = e.target.closest('.sq');
  if (!b) return;
  stopTour();
  show(getRun(b.dataset.key).key, [], null);
  $('#bench').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
});

const v1 = VERSIONS.v1.prompt.split('\n');
const v2 = VERSIONS.v2.prompt.split('\n');
$('#diff').innerHTML = v2.map((l) => (v1.includes(l) ? esc(l) : `<span class="add">+ ${esc(l)}</span>`)).join('\n');
const dead = (vk) => per[vk].filter((r) => r.v.checks.no_dead_air && !r.v.checks.no_dead_air.pass).length;
const N = {
  loose: replay.results.loose.silent, typed: replay.results.typed.silent, tries: replay.results.loose.tries,
  v1calls: per.v1.length, v1dead: dead('v1'), v2dead: dead('v2'),
  refusals: runs.reduce((n, r) => n + r.events.filter((e) => e.type === 'tool' && /not_verified/.test(e.result?.error || '')).length, 0),
  addedLines: v2.filter((l) => !v1.includes(l) && l.trim()).length,
  accounts: Object.keys(ACCOUNTS).length, judgeRuns: sj.judge_runs,
};
document.querySelectorAll('[data-n]').forEach((el) => (el.textContent = N[el.dataset.n]));
document.querySelectorAll('.sq').forEach((b) => b.setAttribute('aria-pressed', String(!S.scenario && !S.fault && b.dataset.key === S.baseKey)));
$('#ran').textContent = `Pinegrove Auto Loans and its ${Object.keys(ACCOUNTS).length} accounts are made up. Main run ${data.started.slice(0, 10)}: agent and simulated caller ${data.models.agent}, judge ${data.models.judge}. Scenario judging ${sj.when.slice(0, 10)}, ${sj.model}.`;
