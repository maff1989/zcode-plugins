'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BIN = path.join(__dirname, '..', 'bin', 'zstate');

const GIT_ENV = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };

function tmpdir(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

function hookEnv(dataDir, projectDir, sessionId) {
  return {
    ...process.env,
    ...GIT_ENV,
    ZCODE_PLUGIN_DATA: dataDir,
    ZCODE_PROJECT_DIR: projectDir,
    ZCODE_SESSION_ID: sessionId,
  };
}

function runHook(event, payload, env, cwd, rawInput) {
  return spawnSync(process.execPath, [BIN, 'hook', event], {
    input: rawInput !== undefined ? rawInput : JSON.stringify(payload),
    encoding: 'utf8',
    cwd,
    env,
    timeout: 60000,
  });
}

function runBin(args, env, cwd) {
  return spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', cwd, env, timeout: 60000 });
}

// Assert the exact proven hook contract: exit 0, exactly one parseable JSON
// object on stdout with only the wrapped keys.
function assertWrapped(result, eventName) {
  assert.strictEqual(result.status, 0, `hook exits 0 (stderr: ${result.stderr})`);
  const nonEmpty = result.stdout.split('\n').filter((l) => l.trim().length);
  assert.strictEqual(nonEmpty.length, 1, `exactly one stdout line, got: ${JSON.stringify(result.stdout)}`);
  const obj = JSON.parse(nonEmpty[0]); // must parse
  assert.deepStrictEqual(Object.keys(obj), ['hookSpecificOutput'], 'only hookSpecificOutput at top level');
  const hso = obj.hookSpecificOutput;
  assert.deepStrictEqual(Object.keys(hso).sort(), ['additionalContext', 'hookEventName'], 'only the two wrapped keys');
  assert.strictEqual(hso.hookEventName, eventName);
  assert.strictEqual(typeof hso.additionalContext, 'string');
  assert.ok(hso.additionalContext.length > 0, 'context text is non-empty');
  return hso.additionalContext;
}

function makeGitRepo() {
  const dir = tmpdir('zstate-hook-repo-');
  const init = spawnSync('git', ['-C', dir, 'init', '-b', 'main'], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  assert.strictEqual(init.status, 0, `git init works (${init.stderr})`);
  const commit = spawnSync(
    'git',
    ['-C', dir, '-c', 'user.email=zstate@test', '-c', 'user.name=zstate', 'commit', '--allow-empty', '-m', 'init'],
    { encoding: 'utf8', env: { ...process.env, ...GIT_ENV } },
  );
  assert.strictEqual(commit.status, 0, `empty commit works (${commit.stderr})`);
  return dir;
}

test('hook SessionStart: wrapped additionalContext in a tmp non-git cwd', () => {
  const work = tmpdir('zstate-hook-ss-');
  const dataDir = tmpdir('zstate-hook-ssdata-');
  const payload = { cwd: work, session_id: 'sess-ss-1', hookEventName: 'SessionStart', source: 'startup', timestamp: '2026-12-12T00:00:00.000Z' };
  const result = runHook('SessionStart', payload, hookEnv(dataDir, work, 'sess-ss-1'), work);
  const context = assertWrapped(result, 'SessionStart');
  assert.ok(context.startsWith('zstate '), `manifest starts with the zstate header, got: ${context}`);
});

test('hook PreToolUse: git push in a tmp git repo emits the wrapped slice', () => {
  const repo = makeGitRepo();
  const dataDir = tmpdir('zstate-hook-ptdata-');
  const payload = {
    cwd: repo,
    session_id: 'sess-pt-1',
    hookEventName: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'git push origin main' },
    tool_use_id: 'call_pt1',
  };
  const result = runHook('PreToolUse', payload, hookEnv(dataDir, repo, 'sess-pt-1'), repo);
  const context = assertWrapped(result, 'PreToolUse');
  assert.strictEqual(context, 'branch main');
});

test('hook PreToolUse: unmatched command emits NOTHING on stdout, exits 0', () => {
  const work = tmpdir('zstate-hook-ptnull-');
  const dataDir = tmpdir('zstate-hook-ptnulldata-');
  const payload = {
    cwd: work,
    session_id: 'sess-pt-2',
    hookEventName: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'ls -la' },
    tool_use_id: 'call_pt2',
  };
  const result = runHook('PreToolUse', payload, hookEnv(dataDir, work, 'sess-pt-2'), work);
  assert.strictEqual(result.status, 0);
  assert.strictEqual(result.stdout, '', 'empty stdout');
});

test('hook PreToolUse: garbage stdin still exits 0 with no stdout', () => {
  const work = tmpdir('zstate-hook-ptbad-');
  const dataDir = tmpdir('zstate-hook-ptbaddata-');
  const result = runHook('PreToolUse', null, hookEnv(dataDir, work, 'sess-pt-3'), work, 'not json {{{');
  assert.strictEqual(result.status, 0);
  assert.strictEqual(result.stdout, '');
});

test('hook PreToolUse: git push drift line includes AGENTS.md after an edit', () => {
  const repo = makeGitRepo();
  const dataDir = tmpdir('zstate-hook-driftdata-');
  fs.writeFileSync(path.join(repo, 'AGENTS.md'), 'baseline');
  const payload = {
    cwd: repo,
    session_id: 'sess-pt-4',
    hookEventName: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'git push' },
    tool_use_id: 'call_pt4a',
  };
  const env = hookEnv(dataDir, repo, 'sess-pt-4');
  // SessionStart first: stores the baseline.
  const ss = runHook('SessionStart', { cwd: repo, session_id: 'sess-pt-4', hookEventName: 'SessionStart', source: 'startup' }, env, repo);
  assertWrapped(ss, 'SessionStart');

  // Then the instruction file changes.
  fs.writeFileSync(path.join(repo, 'AGENTS.md'), 'edited');
  const pt = runHook('PreToolUse', payload, env, repo);
  const context = assertWrapped(pt, 'PreToolUse');
  assert.strictEqual(context.split('\n')[0], 'instr CHANGED since session start: AGENTS.md (re-read them)');
  assert.ok(context.split('\n').some((l) => l === 'branch main'), 'vcs line follows the drift line');
});

test('show: vcs in a non-git cwd exits 0 and degrades to (unavailable', () => {
  const work = tmpdir('zstate-hook-show-');
  const result = runBin(['show', 'vcs'], hookEnv(work, work, 'sess-show'), work);
  assert.strictEqual(result.status, 0);
  assert.ok(result.stdout.includes('(unavailable'), `got: ${result.stdout}`);
});

test('show: unknown class exits 1', () => {
  const work = tmpdir('zstate-hook-showbad-');
  const result = runBin(['show', 'bogus'], hookEnv(work, work, 'sess-showbad'), work);
  assert.strictEqual(result.status, 1);
});

test('show: no arguments prints usage, exits 0', () => {
  const result = runBin([], hookEnv(tmpdir('zstate-hook-usag-'), '', 'x'), tmpdir('zstate-hook-usag2-'));
  assert.strictEqual(result.status, 0);
  assert.ok(result.stdout.includes('usage') || result.stdout.includes('commands:'));
});
