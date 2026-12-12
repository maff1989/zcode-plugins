'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const manifest = require('../lib/manifest');
const instruct = require('../lib/instruct');

function tmpdir(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

// The test runner's pid: alive for the whole run, not pid 1, not self.
const LIVE_PID = process.ppid;

// Injectable runner covering every call the gather stack can make.
function makeExec(spec) {
  return (file, args) => {
    const a = args.join(' ');
    if (file === 'git') {
      if (spec.gitThrows) throw new Error(`fatal: git unavailable (${a})`);
      if (a.includes('--show-toplevel')) return spec.root;
      if (a.includes('--symbolic-full-name')) {
        if (!spec.upstream) throw new Error('fatal: no upstream configured');
        return spec.upstream;
      }
      if (a.includes('rev-parse') && a.includes('HEAD')) return spec.branch;
      if (a.includes('rev-list')) {
        if (!spec.upstream) throw new Error('fatal: bad revision');
        return spec.counts;
      }
      if (a.includes('get-url')) {
        if (!spec.remote) throw new Error('error: no such remote origin');
        return spec.remote;
      }
      throw new Error(`unexpected git call: ${a}`);
    }
    if (file === 'gh') {
      if (a.includes('pr list')) {
        if (!spec.prs) throw new Error('gh: command not found');
        return JSON.stringify(spec.prs);
      }
      if (a.includes('pr view')) {
        if (!spec.rollup) throw new Error('gh: command not found');
        return JSON.stringify({ statusCheckRollup: spec.rollup });
      }
      throw new Error(`unexpected gh call: ${a}`);
    }
    if (file === '/usr/sbin/lsof') {
      if (spec.lsofThrows) throw new Error('lsof: permission denied');
      if (a.includes('-iTCP')) return spec.lsofListeners || '';
      return spec.lsofCwd || '';
    }
    if (file === '/bin/ps') {
      if (a.includes('ppid=')) throw new Error('ps: ancestor walk disabled in fixtures');
      return spec.psOut || '';
    }
    throw new Error(`unexpected call: ${file} ${a}`);
  };
}

// ---- mutation-command matcher ----

test('matcher: positive commands', () => {
  const positives = [
    ['git push', 'git'],
    ['git push origin main', 'git'],
    ['git push --force-with-lease', 'git'],
    ['cd /repo && git push', 'git'],
    ['git merge main', 'git'],
    ['git checkout -b next', 'git'],
    ['git rebase -i HEAD~3', 'git'],
    ['git reset --hard HEAD~1', 'git'],
    ['gh pr create --fill', 'gh'],
    ['cd somewhere && gh pr merge 7 --squash', 'gh'],
    ['gh pr close 3', 'gh'],
    ['npm test', 'test'],
    ['npm run test', 'test'],
    ['pnpm test', 'test'],
    ['pnpm run test', 'test'],
    ['make test', 'test'],
    ['pytest -q', 'test'],
    ['vitest run', 'test'],
    ['jest --ci', 'test'],
    ['true && npm test', 'test'],
  ];
  for (const [cmd, family] of positives) {
    const fam = manifest.matchFamilies(cmd);
    assert.ok(fam, `expected match: ${cmd}`);
    assert.strictEqual(fam[family], true, `${cmd} should hit the ${family} family`);
  }
});

test('matcher: negative commands', () => {
  const negatives = [
    'git status',
    'git log --oneline',
    'git diff',
    'echo git push',
    'gitlog push',
    'git pushx',
    'npm run build',
    'npmtest',
    'ls -la',
    'echo vitest',
    'node -m pytest',
    '',
    'cd /repo && git status',
  ];
  for (const cmd of negatives) {
    assert.strictEqual(manifest.matchFamilies(cmd), null, `expected no match: ${cmd}`);
  }
});

// ---- manifest composition ----

test('composeManifest: hard cap of 20 lines', () => {
  const sections = Array.from({ length: 30 }, (_, i) => ({ text: `line ${i}` }));
  const text = manifest.composeManifest({ text: 'zstate header' }, sections);
  const lines = text.split('\n');
  assert.strictEqual(lines.length, 20);
  assert.strictEqual(lines[0], 'zstate header');
});

test('composeManifest: anomalies first in ci, instr, behind order', () => {
  const sections = [
    { text: 'repo acme/widget branch feature' },
    { text: '! branch feature is 1 behind origin/main', anomaly: 'behind' },
    { text: 'prs #7 OPEN Add widget' },
    { text: 'ci #7: 3 pass, 1 fail, 0 pending', anomaly: 'ci' },
    { text: 'svc 1 process(es)/listener(s) from this worktree: pid 9 node x.js' },
    { text: 'instr CHANGED: AGENTS.md', anomaly: 'instr' },
  ];
  const lines = manifest.composeManifest({ text: 'zstate header' }, sections).split('\n');
  assert.deepStrictEqual(lines.slice(0, 4), [
    'zstate header',
    'ci #7: 3 pass, 1 fail, 0 pending',
    'instr CHANGED: AGENTS.md',
    '! branch feature is 1 behind origin/main',
  ]);
  assert.ok(lines.includes('repo acme/widget branch feature'));
});

// ---- buildManifest with injected gathers ----

test('buildManifest: unavailable sources are omitted, header always present', () => {
  const root = tmpdir('zstate-man-empty-');
  const exec = makeExec({ gitThrows: true, lsofThrows: true, root });
  const text = manifest.buildManifest({ cwd: root, sessionId: 's1', dataDir: tmpdir('zstate-man-data-'), exec, now: 1731234567890 });
  const lines = text.split('\n');
  assert.strictEqual(lines.length, 1);
  assert.match(lines[0], /^zstate \d{4}-\d{2}-\d{2}T/);
});

test('buildManifest: full manifest with anomalies first', () => {
  const root = tmpdir('zstate-man-anom-');
  const dataDir = tmpdir('zstate-man-anomdata-');
  fs.writeFileSync(path.join(root, 'AGENTS.md'), 'current contents');
  // Stale baseline: AGENTS.md content changed since it was stored.
  instruct.persist(dataDir, 'sess-anom', { 'AGENTS.md': instruct.sha256('stale contents') });

  const lsofCwd = `p${LIVE_PID}\nn${root}\n`;
  const lsofListeners = `node   ${LIVE_PID} u  20u  IPv4  0x1  0t0  TCP *:3000 (LISTEN)\n`;
  const exec = makeExec({
    root,
    branch: 'feature/ticket',
    upstream: 'origin/feature/ticket',
    counts: '1\t2',
    remote: 'https://github.com/acme/widget.git',
    prs: [
      { number: 7, title: 'Add widget', state: 'OPEN', headRefName: 'feature/ticket' },
      { number: 6, title: 'Fix bug', state: 'MERGED', headRefName: 'main' },
      { number: 5, title: 'Old', state: 'CLOSED', headRefName: 'old' },
      { number: 4, title: 'Older', state: 'MERGED', headRefName: 'older' },
    ],
    rollup: [
      { context: 'build', state: 'SUCCESS' },
      { context: 'lint', state: 'SUCCESS' },
      { context: 'unit', state: 'FAILURE' },
      { name: 'deploy-preview', status: 'QUEUED' },
    ],
    lsofCwd,
    lsofListeners,
    psOut: `${LIVE_PID} node /x/server.js`,
  });

  const text = manifest.buildManifest({ cwd: root, sessionId: 'sess-anom', dataDir, exec, now: Date.parse('2026-12-12T10:29:27Z') });
  const lines = text.split('\n');
  assert.ok(lines.length <= 20, 'manifest is at most 20 lines');
  assert.match(lines[0], /^zstate 2026-/);
  assert.match(lines[1], /^ci #7: .*1 fail/);
  assert.match(lines[2], /^instr CHANGED: AGENTS\.md/);
  assert.match(lines[3], /^! branch feature\/ticket is 1 behind origin\/feature\/ticket/);
  assert.ok(lines.some((l) => l === 'repo acme/widget branch feature/ticket (ahead 2, behind 1 of origin/feature/ticket)'));
  assert.ok(lines.some((l) => /^prs #7 OPEN Add widget \| #6 MERGED Fix bug \| #5 CLOSED Old$/.test(l)), 'prs: branch PR first, then open, then the rest, capped at 3');
  assert.ok(lines.some((l) => l === `svc 2 process(es)/listener(s) from this worktree: pid ${LIVE_PID} node /x/server.js (port 3000)`));
});

test('buildManifest: no upstream omits the counts; failed gh omits ci', () => {
  const root = tmpdir('zstate-man-noup-');
  const exec = makeExec({
    root,
    branch: 'main',
    remote: 'https://github.com/acme/widget.git',
    prs: null, // gh down
  });
  const text = manifest.buildManifest({ cwd: root, sessionId: 's2', dataDir: tmpdir('zstate-man-noupdata-'), exec, now: 1731234567890 });
  const lines = text.split('\n');
  assert.ok(lines.some((l) => l === 'repo acme/widget branch main'), `got: ${lines.join(' | ')}`);
  assert.ok(!lines.some((l) => l.includes('ahead')));
  assert.ok(!lines.some((l) => l.startsWith('ci')));
  assert.ok(!lines.some((l) => l.startsWith('svc')));
});

test('buildManifest: unchanged instructions report unchanged; no baseline omits the section', () => {
  const root = tmpdir('zstate-man-instr-');
  const dataDir = tmpdir('zstate-man-instrdata-');
  fs.writeFileSync(path.join(root, 'AGENTS.md'), 'v1');

  // First run: no baseline -> section omitted, but baseline gets stored.
  const first = manifest.buildManifest({ cwd: root, sessionId: 's3', dataDir, exec: makeExec({ gitThrows: true, root }), now: 1 });
  assert.ok(!first.split('\n').some((l) => l.startsWith('instr')), 'no baseline, no claim');

  // Second run: baseline exists and nothing changed.
  const second = manifest.buildManifest({ cwd: root, sessionId: 's3', dataDir, exec: makeExec({ gitThrows: true, root }), now: 2 });
  assert.ok(second.split('\n').some((l) => l === 'instr unchanged since session start'));

  // File changed -> anomaly line.
  fs.writeFileSync(path.join(root, 'AGENTS.md'), 'v2');
  const third = manifest.buildManifest({ cwd: root, sessionId: 's3', dataDir, exec: makeExec({ gitThrows: true, root }), now: 3 });
  assert.ok(third.split('\n').some((l) => l.startsWith('instr CHANGED: AGENTS.md')));
});

// ---- PreToolUse slice ----

test('buildPreToolSlice: git-family slice with branch, counts and PR state', () => {
  const root = tmpdir('zstate-slice-git-');
  const exec = makeExec({
    root,
    branch: 'feature/ticket',
    upstream: 'origin/feature/ticket',
    counts: '1\t2',
    remote: 'https://github.com/acme/widget.git',
    prs: [{ number: 7, title: 'Add widget', state: 'OPEN', headRefName: 'feature/ticket' }],
  });
  const slice = manifest.buildPreToolSlice({
    cwd: root,
    sessionId: 's4',
    dataDir: tmpdir('zstate-slice-gitdata-'),
    command: 'git push origin feature/ticket',
    exec,
  });
  assert.strictEqual(slice, 'branch feature/ticket (ahead 2, behind 1 of origin/feature/ticket)\npr #7 OPEN');
});

test('buildPreToolSlice: test-family slice lists worktree services, capped at 3 lines', () => {
  const root = tmpdir('zstate-slice-svc-');
  const sleepers = [];
  for (let i = 0; i < 3; i++) {
    sleepers.push(spawn('/bin/sleep', ['5'], { cwd: root, stdio: 'ignore' }));
  }
  try {
    const psOut = [`${LIVE_PID} node /x/server.js`, ...sleepers.map((p) => `${p.pid} sleep 5`)].join('\n');
    const lsofCwd = [`p${LIVE_PID}`, `n${root}`, ...sleepers.flatMap((p) => [`p${p.pid}`, `n${root}`]), ''].join('\n');
    const lsofListeners = `node   ${LIVE_PID} u  20u  IPv4  0x1  0t0  TCP *:3000 (LISTEN)\n`;
    const exec = makeExec({ root, gitThrows: true, lsofCwd, lsofListeners, psOut });

    const slice = manifest.buildPreToolSlice({
      cwd: root,
      sessionId: 's5',
      dataDir: tmpdir('zstate-slice-svcdata-'),
      command: 'npm test',
      exec,
    });
    const lines = slice.split('\n');
    assert.strictEqual(lines.length, 3, 'service slice capped at 3 lines');
    assert.strictEqual(lines[0], `svc pid ${LIVE_PID} node /x/server.js (port 3000)`);
    for (const line of lines) assert.match(line, /^svc pid /);
  } finally {
    for (const p of sleepers) p.kill('SIGKILL');
  }
});

test('buildPreToolSlice: instruct drift prepends regardless of family', () => {
  const root = tmpdir('zstate-slice-drift-');
  const dataDir = tmpdir('zstate-slice-driftdata-');
  fs.writeFileSync(path.join(root, 'AGENTS.md'), 'now');
  instruct.persist(dataDir, 's6', { 'AGENTS.md': instruct.sha256('then') });

  for (const command of ['git push', 'npm test', 'echo unmatched']) {
    const slice = manifest.buildPreToolSlice({
      cwd: root,
      sessionId: 's6',
      dataDir,
      command,
      exec: makeExec({ gitThrows: true, root }),
    });
    assert.ok(slice, `expected a drift line for: ${command}`);
    assert.strictEqual(
      slice,
      'instr CHANGED since session start: AGENTS.md (re-read them)',
      `drift line first for: ${command}`,
    );
  }
});

test('buildPreToolSlice: unmatched command with no drift returns null', () => {
  const root = tmpdir('zstate-slice-null-');
  const slice = manifest.buildPreToolSlice({
    cwd: root,
    sessionId: 's7',
    dataDir: tmpdir('zstate-slice-nulldata-'),
    command: 'ls -la',
    exec: makeExec({ gitThrows: true, root, lsofThrows: true }),
  });
  assert.strictEqual(slice, null);
  assert.strictEqual(manifest.buildPreToolSlice({ cwd: root, command: undefined, exec: makeExec({ gitThrows: true, root }) }), null);
});
