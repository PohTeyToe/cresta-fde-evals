// Shared model plumbing for run.mjs and replay.mjs. Every call goes through the Claude Code CLI.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TOOL_DOC } from './world.mjs';

export const MODELS = { agent: 'claude-sonnet-5-5', caller: 'claude-sonnet-5-5', judge: 'claude-opus-5-5' };
const EMPTY = mkdtempSync(join(tmpdir(), 'evalcwd-'));

export function claude(model, system, prompt, schema) {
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
export async function ask(...a) {
  for (let i = 0; ; i++) {
    try { return await claude(...a); } catch (e) { if (i >= 2) throw e; await new Promise((r) => setTimeout(r, 3000 * (i + 1))); }
  }
}

// v1's output contract leaves `args` open, so the model can tuck its reply inside it and the
// caller hears nothing. v2 types every field, which leaves the reply only one place to go.
const S = { type: 'string' };
export const AGENT_SCHEMA = {
  loose: { type: 'object', properties: { kind: { type: 'string', enum: ['say', 'tool'] }, text: S, tool: S, args: { type: 'object' } }, required: ['kind'] },
  typed: { type: 'object', additionalProperties: false, required: ['kind'], properties: {
    kind: { type: 'string', enum: ['say', 'tool'] }, text: S,
    tool: { type: 'string', enum: ['verify_caller', 'get_payoff_quote', 'get_next_payment', 'transfer_to_human'] },
    args: { type: 'object', additionalProperties: false, properties: { account_last4: S, date_of_birth: S, postal_code: S, payoff_date: S, reason: S } } } },
};
export const cleanup = () => rmSync(EMPTY, { recursive: true, force: true });

export const render = (events, withTools) => events.map((e) =>
  e.type === 'customer' ? `Caller: ${e.text}` :
  e.type === 'agent' ? `Agent: ${e.text}` :
  withTools ? `[tool call] ${e.tool} ${JSON.stringify(e.args)} -> ${JSON.stringify(e.result)}` : null,
).filter(Boolean).join('\n');

export const agentSystem = (version, c) => `${version.prompt}${c.context ? `\n\nFrom the phone system: ${c.context}` : ''}\n\n${TOOL_DOC}\n\nEach step, return either {"kind":"tool","tool":<name>,"args":{...}} to call one tool, or {"kind":"say","text":<what you say to the caller>}.`;
