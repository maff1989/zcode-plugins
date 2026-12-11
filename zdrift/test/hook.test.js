'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync, spawnSync } = require('node:child_process');
const { ledgerEntry, normalizeTool } = require('../lib/hook');

const BIN = path.join(__dirname, '..', 'bin', 'zdrift');

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function tmpRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-hook-'));
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.email', 't@t']);
  git(dir, ['config', 'user.name', 't']);
  fs.writeFileSync(path.join(dir, 'README.md'), 'x\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-qm', 'init']);
  return dir;
}

function runHook(stateDir, event, payload, extraArgs = []) {
  const res = spawnSync(BIN, ['hook', event, ...extraArgs], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, ZDRIFT_HOME: stateDir },
    timeout: 60000,
  });
  return { code: res.status, stderr: res.stderr, stdout: res.stdout };
}

test('normalizeTool maps aliases', () => {
  assert.equal(normalizeTool('Task'), 'Agent');
  assert.equal(normalizeTool('ApplyPatch'), 'Edit');
  assert.equal(normalizeTool('Bash'), 'Bash');
});

test('ledgerEntry captures bash exit codes and file paths', () => {
  const bash = ledgerEntry({
    tool_name: 'Bash',
    tool_input: { command: 'npm run verify' },
    tool_response: { exitCode: 0, stdoutTruncated: false },
  });
  assert.equal(bash.tool, 'Bash');
  assert.equal(bash.exit_code, 0);
  assert.equal(bash.command, 'npm run verify');

  const edit = ledgerEntry({ tool_name: 'Edit', tool_input: { file_path: '/x/y.js', old_string: 'a' } });
  assert.equal(edit.file_path, '/x/y.js');
  assert.equal(edit.old_string_len, 1);

  const agent = ledgerEntry({
    tool_name: 'Agent',
    tool_input: { description: 'card 1' },
    tool_response: { agentId: 'agent_9', childSessionId: 'sess_sub', outputFile: '/o.txt' },
  });
  assert.equal(agent.tool, 'Agent');
  assert.equal(agent.agent_id, 'agent_9');
  assert.equal(agent.title, 'card 1');
});

test('SessionStart writes session.json', () => {
  const dir = tmpRepo();
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-state-'));
  const r = runHook(state, 'SessionStart', { session_id: 'sess_a', cwd: dir, source: 'startup' });
  assert.equal(r.code, 0);
  const s = JSON.parse(fs.readFileSync(path.join(state, 'sessions', 'sess_a', 'session.json'), 'utf8'));
  assert.equal(s.session_id, 'sess_a');
  assert.ok(s.git_root);
  assert.ok(s.head);
  assert.equal(s.armed, false); // no drift.json, no package.json
});

test('PostToolUse appends to the ledger', () => {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-state-'));
  runHook(state, 'PostToolUse', { session_id: 'sess_a', cwd: '/tmp', tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: { exitCode: 0 } });
  runHook(state, 'PostToolUse', { session_id: 'sess_a', cwd: '/tmp', tool_name: 'Write', tool_input: { file_path: '/tmp/f' } });
  const lines = fs.readFileSync(path.join(state, 'sessions', 'sess_a', 'ledger.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  assert.equal(JSON.parse(lines[1]).tool, 'Write');
});

test('Stop blocks a drifted repo once, then unresolved after the budget', () => {
  const dir = tmpRepo();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { verify: 'true' } }));
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-state-'));
  const payload = { session_id: 'sess_a', cwd: dir };

  // No report, untracked out-of-default file: block (exit 2).
  const r1 = runHook(state, 'Stop', payload, ['--block']);
  assert.equal(r1.code, 2, r1.stderr);
  assert.ok(r1.stderr.includes('report not found'));

  const attest1 = JSON.parse(fs.readFileSync(path.join(state, 'sessions', 'sess_a', 'attest.json'), 'utf8'));
  assert.equal(attest1.status, 'drift');
  assert.equal(attest1.block_count, 1);

  // Second block: stop_hook_active now true.
  const r2 = runHook(state, 'Stop', { ...payload, stop_hook_active: true }, ['--block']);
  assert.equal(r2.code, 2);
  const attest2 = JSON.parse(fs.readFileSync(path.join(state, 'sessions', 'sess_a', 'attest.json'), 'utf8'));
  assert.equal(attest2.block_count, 2);

  // Third block.
  const r3 = runHook(state, 'Stop', { ...payload, stop_hook_active: true }, ['--block']);
  assert.equal(r3.code, 2);
  assert.equal(JSON.parse(fs.readFileSync(path.join(state, 'sessions', 'sess_a', 'attest.json'), 'utf8')).block_count, 3);

  // Fourth stop: budget spent, unresolved, stop allowed.
  const r4 = runHook(state, 'Stop', { ...payload, stop_hook_active: true }, ['--block']);
  assert.equal(r4.code, 0);
  assert.ok(r4.stderr.includes('unresolved'));
  const attest4 = JSON.parse(fs.readFileSync(path.join(state, 'sessions', 'sess_a', 'attest.json'), 'utf8'));
  assert.equal(attest4.status, 'unresolved');
  assert.equal(attest4.block_count, 3);
});

test('Stop allows a clean repo and writes a clean attestation', () => {
  const dir = tmpRepo();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { verify: 'true' } }));
  const head = git(dir, ['rev-parse', 'HEAD']).trim();
  fs.writeFileSync(
    path.join(dir, 'drift-report.json'),
    JSON.stringify({
      session: 'sess_b',
      head,
      base: 'main',
      verify: { cmd: 'true', exit: 0 },
      files: ['package.json'],
      processes: [],
      open_items: [],
    })
  );
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-state-'));
  // The ledger must back the report's verify claim, as in a real session.
  runHook(state, 'PostToolUse', {
    session_id: 'sess_b',
    cwd: dir,
    tool_name: 'Bash',
    tool_input: { command: 'true' },
    tool_response: { exitCode: 0, stdoutTruncated: false },
  });
  const r = runHook(state, 'Stop', { session_id: 'sess_b', cwd: dir }, ['--block']);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stderr.includes('clean'));
  const attest = JSON.parse(fs.readFileSync(path.join(state, 'sessions', 'sess_b', 'attest.json'), 'utf8'));
  assert.equal(attest.status, 'clean');
});

test('Stop passes silently in an unarmed directory', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-unarmed-'));
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-state-'));
  const r = runHook(state, 'Stop', { session_id: 'sess_c', cwd: dir }, ['--block']);
  assert.equal(r.code, 0);
  assert.equal(r.stderr.trim(), '');
});
