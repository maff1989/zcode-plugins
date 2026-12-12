'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const ci = require('../lib/ci');

function execFor(spec) {
  return (file, args) => {
    const a = args.join(' ');
    if (file !== 'git' && file !== 'gh') throw new Error(`unexpected ${file}`);
    if (a.includes('rev-parse') && a.includes('--abbrev-ref') && a.includes('HEAD')) {
      if (!spec.branch) throw new Error('fatal: not a git repository');
      return spec.branch;
    }
    if (a.includes('remote') && a.includes('get-url')) {
      if (!spec.remote) throw new Error('error: no such remote');
      return spec.remote;
    }
    if (file === 'gh') {
      if (spec.ghFails) throw new Error('gh: command not found');
      return JSON.stringify(spec.rollupJson);
    }
    throw new Error(`unexpected call: ${a}`);
  };
}

const PRS = [
  { number: 12, title: 'Add widget', state: 'OPEN', headRefName: 'feature/ticket' },
  { number: 9, title: 'Old thing', state: 'MERGED', headRefName: 'main' },
];

test('classifyCheck: StatusContext and CheckRun shapes', () => {
  assert.strictEqual(ci.classifyCheck({ state: 'SUCCESS' }), 'pass');
  assert.strictEqual(ci.classifyCheck({ state: 'FAILURE' }), 'fail');
  assert.strictEqual(ci.classifyCheck({ state: 'ERROR' }), 'fail');
  assert.strictEqual(ci.classifyCheck({ state: 'PENDING' }), 'pending');
  assert.strictEqual(ci.classifyCheck({ state: 'EXPECTED' }), 'pending');
  assert.strictEqual(ci.classifyCheck({ state: 'WEIRD' }), 'other');
  assert.strictEqual(ci.classifyCheck({ status: 'COMPLETED', conclusion: 'SUCCESS' }), 'pass');
  assert.strictEqual(ci.classifyCheck({ status: 'COMPLETED', conclusion: 'FAILURE' }), 'fail');
  assert.strictEqual(ci.classifyCheck({ status: 'COMPLETED', conclusion: 'TIMED_OUT' }), 'fail');
  assert.strictEqual(ci.classifyCheck({ status: 'COMPLETED', conclusion: 'SKIPPED' }), 'other');
  assert.strictEqual(ci.classifyCheck({ status: 'QUEUED' }), 'pending');
  assert.strictEqual(ci.classifyCheck({ status: 'IN_PROGRESS' }), 'pending');
  assert.strictEqual(ci.classifyCheck({}), 'other');
});

test('gatherCi: summarizes the branch PR rollup', () => {
  const exec = execFor({
    branch: 'feature/ticket',
    remote: 'https://github.com/acme/widget.git',
    rollupJson: {
      statusCheckRollup: [
        { __typename: 'StatusContext', context: 'build', state: 'SUCCESS' },
        { __typename: 'StatusContext', context: 'lint', state: 'SUCCESS' },
        { __typename: 'CheckRun', name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' },
        { __typename: 'CheckRun', name: 'deploy-preview', status: 'QUEUED' },
      ],
    },
  });
  const out = ci.gatherCi('/repo', PRS, { exec });
  assert.ok(out, 'expected a result');
  assert.strictEqual(out.summary, '#12: 2 pass, 1 fail, 1 pending');
  assert.ok(out.detail.includes('test'));
});

test('gatherCi: picks the branch PR first, then the first OPEN, then the first', () => {
  const seen = [];
  const exec = (file, args) => {
    const a = args.join(' ');
    if (file === 'gh') {
      seen.push(a);
      return JSON.stringify({ statusCheckRollup: [{ state: 'SUCCESS' }] });
    }
    if (a.includes('abbrev-ref')) return 'feature/ticket';
    if (a.includes('get-url')) return 'https://github.com/acme/widget.git';
    throw new Error(`unexpected: ${a}`);
  };

  // The branch PR wins even when it is not first in the list.
  ci.gatherCi(
    '/repo',
    [
      { number: 20, title: 'Old', state: 'MERGED', headRefName: 'stale-branch' },
      { number: 12, title: 'Mine', state: 'OPEN', headRefName: 'feature/ticket' },
    ],
    { exec },
  );
  assert.ok(seen.at(-1).includes('pr view 12'), `branch PR first, got: ${seen.at(-1)}`);

  // No branch PR: the first OPEN PR wins.
  ci.gatherCi(
    '/repo',
    [
      { number: 9, title: 'Merged thing', state: 'MERGED', headRefName: 'done' },
      { number: 15, title: 'Open thing', state: 'OPEN', headRefName: 'other' },
    ],
    { exec },
  );
  assert.ok(seen.at(-1).includes('pr view 15'), `first OPEN wins, got: ${seen.at(-1)}`);

  // Nothing open: the first of the list.
  ci.gatherCi(
    '/repo',
    [
      { number: 9, title: 'Merged thing', state: 'MERGED', headRefName: 'done' },
      { number: 3, title: 'Closed thing', state: 'CLOSED', headRefName: 'gone' },
    ],
    { exec },
  );
  assert.ok(seen.at(-1).includes('pr view 9'), `first of the list wins, got: ${seen.at(-1)}`);
});

test('gatherCi: null when gh fails, no PRs, or no repo slug', () => {
  const failing = execFor({ branch: 'feature/ticket', remote: 'https://github.com/acme/widget.git', ghFails: true });
  assert.strictEqual(ci.gatherCi('/repo', PRS, { exec: failing }), null);

  const noPrs = execFor({ branch: 'main', remote: 'https://github.com/acme/widget.git' });
  assert.strictEqual(ci.gatherCi('/repo', [], { exec: noPrs }), null);
  assert.strictEqual(ci.gatherCi('/repo', null, { exec: noPrs }), null);

  const noRemote = execFor({ branch: 'main' });
  assert.strictEqual(ci.gatherCi('/repo', PRS, { exec: noRemote }), null);
});
