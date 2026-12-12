'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const vcs = require('../lib/vcs');

test('parseRemoteSlug: https form', () => {
  assert.strictEqual(vcs.parseRemoteSlug('https://github.com/acme/widget.git'), 'acme/widget');
  assert.strictEqual(vcs.parseRemoteSlug('https://github.com/acme/widget'), 'acme/widget');
  assert.strictEqual(vcs.parseRemoteSlug('http://github.com/acme/widget.git'), 'acme/widget');
});

test('parseRemoteSlug: scp-like ssh form', () => {
  assert.strictEqual(vcs.parseRemoteSlug('git@github.com:acme/widget.git'), 'acme/widget');
  assert.strictEqual(vcs.parseRemoteSlug('git@gitlab.com:acme/widget.git'), 'acme/widget');
});

test('parseRemoteSlug: ssh:// form', () => {
  assert.strictEqual(vcs.parseRemoteSlug('ssh://git@github.com/acme/widget.git'), 'acme/widget');
  assert.strictEqual(vcs.parseRemoteSlug('ssh://git@git.example.com/acme/widget'), 'acme/widget');
});

test('parseRemoteSlug: not a parseable remote', () => {
  assert.strictEqual(vcs.parseRemoteSlug('/local/path/only.git'), null);
  assert.strictEqual(vcs.parseRemoteSlug('git@github.com:single-segment'), null);
  assert.strictEqual(vcs.parseRemoteSlug(null), null);
  assert.strictEqual(vcs.parseRemoteSlug(''), null);
});

// ---- gatherVcs with an injected runner ----

function makeExec(spec) {
  return (file, args) => {
    const a = args.join(' ');
    if (file !== 'git' && file !== 'gh') throw new Error(`unexpected ${file}`);
    if (a.includes('--show-toplevel')) {
      if (spec.noGit) throw new Error('fatal: not a git repository');
      return spec.root || '/repo';
    }
    if (a.includes('rev-parse') && a.includes('--symbolic-full-name')) {
      if (!spec.upstream) throw new Error('fatal: no upstream configured');
      return spec.upstream;
    }
    if (a.includes('rev-parse') && a.includes('--abbrev-ref') && a.includes('HEAD')) {
      if (spec.noGit) throw new Error('fatal: not a git repository');
      return spec.branch;
    }
    if (a.includes('rev-list')) {
      if (!spec.upstream) throw new Error('fatal: bad revision');
      return spec.counts;
    }
    if (a.includes('remote') && a.includes('get-url')) {
      if (!spec.remote) throw new Error('error: no such remote origin');
      return spec.remote;
    }
    if (file === 'gh') {
      if (!spec.prs) throw new Error('gh: command not found');
      return JSON.stringify(spec.prs);
    }
    throw new Error(`unexpected git call: ${a}`);
  };
}

test('gatherVcs: happy path with upstream, slug and PRs', () => {
  const exec = makeExec({
    branch: 'feature/ticket',
    upstream: 'origin/feature/ticket',
    counts: '5\t2', // left = upstream-only (behind), right = HEAD-only (ahead)
    remote: 'https://github.com/acme/widget.git',
    prs: [
      { number: 7, title: 'Add widget', state: 'OPEN', headRefName: 'feature/ticket' },
      { number: 6, title: 'Fix bug', state: 'MERGED', headRefName: 'main' },
    ],
  });
  const v = vcs.gatherVcs('/repo', { exec });
  assert.deepStrictEqual(v, {
    branch: 'feature/ticket',
    upstream: 'origin/feature/ticket',
    ahead: 2,
    behind: 5,
    repoSlug: 'acme/widget',
    prs: [
      { number: 7, title: 'Add widget', state: 'OPEN', headRefName: 'feature/ticket' },
      { number: 6, title: 'Fix bug', state: 'MERGED', headRefName: 'main' },
    ],
  });
});

test('gatherVcs: upstream absent degrades to nulls, no rev-list call', () => {
  const exec = makeExec({ branch: 'main', remote: 'git@github.com:acme/widget.git' });
  const v = vcs.gatherVcs('/repo', { exec });
  assert.strictEqual(v.branch, 'main');
  assert.strictEqual(v.upstream, null);
  assert.strictEqual(v.ahead, null);
  assert.strictEqual(v.behind, null);
  assert.strictEqual(v.repoSlug, 'acme/widget');
  assert.strictEqual(v.prs, null);
});

test('gatherVcs: gh failure yields prs null without touching the rest', () => {
  const exec = makeExec({
    branch: 'main',
    upstream: 'origin/main',
    counts: '0\t0',
    remote: 'https://github.com/acme/widget.git',
    prs: null, // gh throws
  });
  const v = vcs.gatherVcs('/repo', { exec });
  assert.strictEqual(v.branch, 'main');
  assert.strictEqual(v.repoSlug, 'acme/widget');
  assert.strictEqual(v.prs, null);
});

test('gatherVcs: no origin remote, no slug, no PR call', () => {
  const exec = makeExec({ branch: 'main' });
  const v = vcs.gatherVcs('/repo', { exec });
  assert.strictEqual(v.repoSlug, null);
  assert.strictEqual(v.prs, null);
});

test('gatherVcs: non-git directory returns null overall', () => {
  const exec = makeExec({ noGit: true });
  assert.strictEqual(vcs.gatherVcs('/not-a-repo', { exec }), null);
});

test('gatherVcs: unparseable remote URL yields null slug', () => {
  const exec = makeExec({ branch: 'main', remote: '/weird/local-remote' });
  const v = vcs.gatherVcs('/repo', { exec });
  assert.strictEqual(v.repoSlug, null);
  assert.strictEqual(v.prs, null);
});

test('gitRoot: root inside a repo, null outside', () => {
  assert.strictEqual(vcs.gitRoot('/repo', { exec: makeExec({ root: '/repo' }) }), '/repo');
  assert.strictEqual(vcs.gitRoot('/not-a-repo', { exec: makeExec({ noGit: true }) }), null);
});
