'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { runChecks, gitFacts, ledgerBacksClaim, rootVariants } = require('../lib/check');

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function tmpRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-chk-'));
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.email', 't@t']);
  git(dir, ['config', 'user.name', 't']);
  fs.mkdirSync(path.join(dir, 'src'));
  fs.mkdirSync(path.join(dir, 'tests'));
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'a\n');
  fs.writeFileSync(path.join(dir, 'tests', 'a.test.js'), 'test\n');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { verify: 'true' } }));
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-qm', 'init']);
  return dir;
}

function writeDrift(dir, cfgObj) {
  fs.mkdirSync(path.join(dir, '.zcode'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.zcode', 'drift.json'), JSON.stringify(cfgObj));
}

const noStrays = () => ({ processes: [], listeners: [] });

test('gitFacts lists changed, untracked, and deleted files', () => {
  const dir = tmpRepo();
  fs.writeFileSync(path.join(dir, 'src', 'b.js'), 'b\n'); // modified? new file in src
  fs.writeFileSync(path.join(dir, 'untracked.txt'), 'u\n');
  fs.unlinkSync(path.join(dir, 'tests', 'a.test.js'));

  const facts = gitFacts(dir, 'main');
  assert.ok(facts.changed.includes('src/b.js'));
  assert.ok(facts.changed.includes('untracked.txt'));
  assert.ok(facts.deleted.includes('tests/a.test.js'));
});

test('clean repo with report and passing verify is clean', () => {
  const dir = tmpRepo();
  writeDrift(dir, {
    verify: 'true',
    base: 'main',
    allowed_paths: ['src/**', 'tests/**', '.zcode/**', 'drift-report.json'],
    ports: [],
  });
  const head = git(dir, ['rev-parse', 'HEAD']).trim();
  fs.writeFileSync(path.join(dir, 'src', 'b.js'), 'b\n');
  fs.writeFileSync(
    path.join(dir, 'drift-report.json'),
    JSON.stringify({
      session: 'sess_t',
      head,
      base: 'main',
      verify: { cmd: 'true', exit: 0 },
      files: ['src/b.js', '.zcode/drift.json'],
      processes: [],
      open_items: [],
    })
  );

  const result = runChecks({
    cwd: dir,
    session: 'sess_t',
    ledger: [{ tool: 'Bash', command: 'true', exit_code: 0, truncated: false }],
    scan: noStrays,
  });

  assert.equal(result.status, 'clean', JSON.stringify(result.checks, null, 2));
  assert.equal(result.checks.find((c) => c.name === 'verify').status, 'pass');
  assert.equal(result.checks.find((c) => c.name === 'report').status, 'pass');
  assert.equal(result.checks.find((c) => c.name === 'scope').status, 'pass');
});

test('out-of-scope file fails the scope check', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: 'true', base: 'main', allowed_paths: ['src/**', '.zcode/**'], ports: [] });
  fs.mkdirSync(path.join(dir, 'elsewhere'));
  fs.writeFileSync(path.join(dir, 'elsewhere', 'x.js'), 'x\n');

  const result = runChecks({ cwd: dir, scan: noStrays });
  const scope = result.checks.find((c) => c.name === 'scope');
  assert.equal(scope.status, 'fail');
  assert.ok(scope.items.some((i) => i.includes('outside allowed paths: elsewhere/x.js')));
});

test('deleted test file fails without boundary_test, passes with it', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: 'true', base: 'main', allowed_paths: [], ports: [] });
  fs.unlinkSync(path.join(dir, 'tests', 'a.test.js'));

  const head = git(dir, ['rev-parse', 'HEAD']).trim();
  const report = {
    session: 'sess_t',
    head,
    base: 'main',
    verify: { cmd: 'true', exit: 0 },
    files: [],
    processes: [],
    open_items: [],
  };

  const without = runChecks({ cwd: dir, scan: noStrays });
  const scope1 = without.checks.find((c) => c.name === 'scope');
  assert.equal(scope1.status, 'fail');
  assert.ok(scope1.items.some((i) => i.startsWith('deleted test file: tests/a.test.js')));

  fs.writeFileSync(path.join(dir, 'drift-report.json'), JSON.stringify({ ...report, boundary_test: 'suite retired, covered by src tests' }));
  const withBt = runChecks({ cwd: dir, scan: noStrays });
  const scope2 = withBt.checks.find((c) => c.name === 'scope');
  assert.equal(scope2.status, 'pass');
  assert.ok(scope2.items.some((i) => i.includes('boundary_test accepted')));
});

test('stray process and listener fail the proc check', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: 'true', base: 'main', ports: [43100] });
  const scan = () => ({
    processes: [{ pid: 4242, cwd: dir, command: 'node server.js' }],
    listeners: [{ pid: 4242, port: 43100, command: 'node' }],
  });
  const result = runChecks({ cwd: dir, scan });
  const procCheck = result.checks.find((c) => c.name === 'proc');
  assert.equal(procCheck.status, 'fail');
  assert.ok(procCheck.items.some((i) => i.includes('pid 4242')));
  assert.ok(procCheck.items.some((i) => i.includes('port 43100')));
});

test('process started from worktree files blocks even without a port', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: 'true', base: 'main', ports: [] });
  const scan = () => ({
    processes: [{ pid: 5150, cwd: dir, command: `node ${dir}/worker.js` }],
    listeners: [],
  });
  const result = runChecks({ cwd: dir, scan });
  const procCheck = result.checks.find((c) => c.name === 'proc');
  assert.equal(procCheck.status, 'fail');
  assert.ok(procCheck.items.some((i) => i.includes('pid 5150')));
});

test('in-worktree infrastructure process is a note, not a block', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: 'true', base: 'main', ports: [] });
  const scan = () => ({
    processes: [
      { pid: 6001, cwd: dir, command: '/opt/homebrew/bin/deja mcp' },
      { pid: 6002, cwd: dir, command: '/bin/zsh -c . /Users/x/.zcode/cli/exec/shell-snippet' },
    ],
    listeners: [],
  });
  const result = runChecks({ cwd: dir, scan });
  const procCheck = result.checks.find((c) => c.name === 'proc');
  assert.equal(procCheck.status, 'pass');
  assert.ok(procCheck.items.some((i) => i.startsWith('note: pid 6001')));
  assert.ok(procCheck.items.some((i) => i.startsWith('note: pid 6002')));
});

test('failing verify command fails only under verify_at_stop (evidence-only default)', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: 'exit 3', base: 'main', ports: [] });
  const result = runChecks({ cwd: dir, scan: noStrays });
  const verify = result.checks.find((c) => c.name === 'verify');
  assert.equal(verify.status, 'skip'); // no report claim: nothing to validate, no execution

  writeDrift(dir, { verify: 'exit 3', base: 'main', ports: [], verify_at_stop: true });
  const strict = runChecks({ cwd: dir, scan: noStrays });
  const strictVerify = strict.checks.find((c) => c.name === 'verify');
  assert.equal(strictVerify.status, 'fail');
  assert.ok(strictVerify.detail.includes('exited 3'));
});

test('plan-less repo validates a verify claim by fresh ledger evidence only', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: 'npm run verify', base: 'main', ports: [] });
  fs.writeFileSync(path.join(dir, 'a.js'), 'x\n'); // worktree change; verify never really ran
  fs.writeFileSync(
    path.join(dir, 'drift-report.json'),
    JSON.stringify({
      session: 'sess_t',
      head: git(dir, ['rev-parse', 'HEAD']).trim(),
      base: 'main',
      verify: { cmd: 'npm run verify', exit: 0 },
      files: ['a.js'],
      processes: [],
      open_items: [],
    })
  );
  const result = runChecks({
    cwd: dir,
    session: 'sess_t',
    ledger: [
      { ts: '2026-12-12T10:00:00Z', tool: 'Write', file_path: '/a.js' },
      { ts: '2026-12-12T10:05:00Z', tool: 'Bash', command: 'npm run verify', exit_code: 0, truncated: false },
    ],
    scan: noStrays,
  });
  const verify = result.checks.find((c) => c.name === 'verify');
  assert.equal(verify.status, 'pass', verify.detail);
  assert.ok(verify.detail.includes('ran clean and fresh'));
  assert.equal(result.verify.evidence_only, true);
});

test('docs-only null verify skips the verify check', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: null, base: 'main', allowed_paths: [], ports: [] });
  const result = runChecks({ cwd: dir, scan: noStrays });
  const verify = result.checks.find((c) => c.name === 'verify');
  assert.equal(verify.status, 'skip');
  assert.ok(verify.detail.includes('docs-only'));
});

test('report claiming verify pass without a ledger match fails', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: 'true', base: 'main', allowed_paths: [], ports: [] });
  const head = git(dir, ['rev-parse', 'HEAD']).trim();
  fs.writeFileSync(
    path.join(dir, 'drift-report.json'),
    JSON.stringify({
      session: 'sess_t',
      head,
      base: 'main',
      verify: { cmd: 'npm run verify', exit: 0 },
      files: [],
      processes: [],
      open_items: [],
    })
  );
  const result = runChecks({ cwd: dir, session: 'sess_t', ledger: [], scan: noStrays });
  const verify = result.checks.find((c) => c.name === 'verify');
  assert.equal(verify.status, 'fail');
  assert.ok(verify.detail.includes('claim not backed'));
});

test('stale report head fails the report check', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: 'true', base: 'main', allowed_paths: [], ports: [] });
  fs.writeFileSync(
    path.join(dir, 'drift-report.json'),
    JSON.stringify({
      session: 'sess_t',
      head: '0000000000000000000000000000000000000000',
      base: 'main',
      verify: { cmd: 'true', exit: 0 },
      files: [],
      processes: [],
      open_items: [],
    })
  );
  const result = runChecks({ cwd: dir, session: 'sess_t', ledger: [], scan: noStrays });
  const report = result.checks.find((c) => c.name === 'report');
  assert.equal(report.status, 'fail');
  assert.ok(report.items.some((i) => i.startsWith('stale head')));
});

test('missing report fails the report check', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: 'true', base: 'main', allowed_paths: [], ports: [] });
  const result = runChecks({ cwd: dir, scan: noStrays });
  const report = result.checks.find((c) => c.name === 'report');
  assert.equal(report.status, 'fail');
  assert.ok(report.items.some((i) => i.startsWith('report not found')));
});

test('unarmed repo yields status unarmed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-unarmed-'));
  const result = runChecks({ cwd: dir, scan: noStrays });
  assert.equal(result.status, 'unarmed');
});

test('ledgerBacksClaim matches substrings and requires exit 0', () => {
  const ledger = [
    { tool: 'Bash', command: 'cd /repo && npm run verify', exit_code: 0, truncated: false },
    { tool: 'Bash', command: 'npm run verify', exit_code: 1, truncated: false },
  ];
  assert.equal(ledgerBacksClaim(ledger, 'npm run verify').ok, true);
  const truncated = [{ tool: 'Bash', command: 'npm run verify', exit_code: 0, truncated: true }];
  assert.equal(ledgerBacksClaim(truncated, 'npm run verify').ok, false);
  assert.equal(ledgerBacksClaim([], 'npm run verify').ok, false);
  assert.equal(ledgerBacksClaim(ledger, '').ok, false);
});

test('a short unrelated ledger entry cannot back a claimed command', () => {
  // Reverse containment would let "true" back "npm run verify || true".
  const ledger = [{ tool: 'Bash', command: 'true', exit_code: 0, truncated: false }];
  assert.equal(ledgerBacksClaim(ledger, 'npm run verify || true').ok, false);
  assert.equal(ledgerBacksClaim(ledger, 'x').ok, false); // too short to check
});

test('rootVariants covers physical, logical, and cwd spellings', () => {
  const variants = rootVariants('/private/tmp/repo', '/tmp/repo');
  assert.ok(variants.includes('/private/tmp/repo'));
  assert.ok(variants.includes('/tmp/repo'));
  // A command citing either spelling references the worktree.
  for (const v of variants) {
    assert.ok(`/bin/zsh -c cd ${v} && make`.includes(v));
  }
  const plain = rootVariants('/Users/x/repo', null);
  assert.deepEqual(plain, ['/Users/x/repo']);
});

test('listener with an unknown pid is a note, not a block', () => {
  const dir = tmpRepo();
  writeDrift(dir, { verify: 'true', base: 'main', ports: [43100] });
  const scan = () => ({
    processes: [],
    listeners: [{ pid: null, port: 43100, command: '(unknown)' }],
  });
  const result = runChecks({ cwd: dir, scan });
  const procCheck = result.checks.find((c) => c.name === 'proc');
  assert.equal(procCheck.status, 'pass');
  assert.ok(procCheck.items.some((i) => i.startsWith('note: port 43100 LISTEN pid unknown')));
});

test('repository with no commits runs the checks without a head', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-empty-'));
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.email', 't@t']);
  git(dir, ['config', 'user.name', 't']);
  fs.mkdirSync(path.join(dir, '.zcode'));
  fs.writeFileSync(path.join(dir, '.zcode', 'drift.json'), JSON.stringify({ verify: 'true', allowed_paths: [], ports: [] }));
  fs.writeFileSync(
    path.join(dir, 'drift-report.json'),
    JSON.stringify({
      session: 'sess_t',
      head: null,
      base: null,
      verify: { cmd: 'true', exit: 0 },
      files: ['.zcode/drift.json'],
      processes: [],
      open_items: [],
    })
  );
  const result = runChecks({
    cwd: dir,
    session: 'sess_t',
    ledger: [{ tool: 'Bash', command: 'true', exit_code: 0, truncated: false }],
    scan: noStrays,
  });
  assert.equal(result.head, null);
  const report = result.checks.find((c) => c.name === 'report');
  assert.equal(report.status, 'pass', JSON.stringify(report.items));
  assert.equal(result.status, 'clean', JSON.stringify(result.checks));
});

test('docs-only repo passes with verify null in the report', () => {
  const dir = tmpRepo();
  fs.rmSync(path.join(dir, 'package.json'));
  writeDrift(dir, { verify: null, base: 'main', allowed_paths: [], ports: [] });
  const head = git(dir, ['rev-parse', 'HEAD']).trim();
  fs.writeFileSync(
    path.join(dir, 'drift-report.json'),
    JSON.stringify({
      session: 'sess_t',
      head,
      base: 'main',
      verify: null,
      files: ['package.json', '.zcode/drift.json'],
      processes: [],
      open_items: [],
    })
  );
  const result = runChecks({ cwd: dir, session: 'sess_t', ledger: [], scan: noStrays });
  assert.equal(result.checks.find((c) => c.name === 'verify').status, 'skip');
  assert.equal(result.checks.find((c) => c.name === 'report').status, 'pass', JSON.stringify(result.checks.find((c) => c.name === 'report')));
  assert.equal(result.status, 'clean', JSON.stringify(result.checks));
});
