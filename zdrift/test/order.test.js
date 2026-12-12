'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const orderMod = require('../lib/order');

function ledger(events) {
  // events: [ts, tool, command|title, extra]
  return events.map(([ts, tool, rest, extra]) =>
    Object.assign({ ts, tool }, tool === 'Bash' ? { command: rest, exit_code: 0, truncated: false } : { title: rest }, extra || {})
  );
}

test('commandEvidence accepts a clean run with nothing after it', () => {
  const ev = orderMod.commandEvidence(
    ledger([
      ['2026-12-12T10:00:00Z', 'Write', '/f'],
      ['2026-12-12T10:01:00Z', 'Bash', 'cd /repo && npm run verify'],
    ]),
    'npm run verify'
  );
  assert.equal(ev.ok, true);
});

test('commandEvidence is stale when any tool event follows the run', () => {
  const ev = orderMod.commandEvidence(
    ledger([
      ['2026-12-12T10:01:00Z', 'Bash', 'npm run verify'],
      ['2026-12-12T10:02:00Z', 'Write', '/f'], // edited after verifying
    ]),
    'npm run verify'
  );
  assert.equal(ev.ok, false);
  assert.match(ev.reason, /stale/);
});

test('commandEvidence rejects failed, truncated, missing, and too-short claims', () => {
  assert.equal(orderMod.commandEvidence(ledger([['2026-12-12T10:00:00Z', 'Bash', 'npm run verify', { exit_code: 1 }]]), 'npm run verify').ok, false);
  assert.equal(orderMod.commandEvidence(ledger([['2026-12-12T10:00:00Z', 'Bash', 'npm run verify', { truncated: true }]]), 'npm run verify').ok, false);
  assert.equal(orderMod.commandEvidence(ledger([]), 'npm run verify').ok, false);
  assert.equal(orderMod.commandEvidence(ledger([]), 'x').ok, false);
});

test('commandEvidence ignores zdrift own read-only runs after the verify', () => {
  // verify, then the recommended self-check: must NOT go stale.
  const withCheck = orderMod.commandEvidence(
    ledger([
      ['2026-12-12T10:00:00Z', 'Bash', 'npm run verify'],
      ['2026-12-12T10:01:00Z', 'Bash', '/cache/zdrift/0.2.0/bin/zdrift check --block'],
      ['2026-12-12T10:02:00Z', 'Bash', 'zdrift explain'],
    ]),
    'npm run verify'
  );
  assert.equal(withCheck.ok, true);

  // A real work event after verify still stales it.
  const withWork = orderMod.commandEvidence(
    ledger([
      ['2026-12-12T10:00:00Z', 'Bash', 'npm run verify'],
      ['2026-12-12T10:01:00Z', 'Bash', 'zdrift clean --rm'], // mutating: counts as activity
    ]),
    'npm run verify'
  );
  assert.equal(withWork.ok, false);
});

test('orderTags extracts id:hash pairs from dispatch prompts', () => {
  const tags = orderMod.orderTags('Do ZDR-41 [zdrift-order:ZDR-41:abc123def456] and return.');
  assert.deepEqual(tags, [{ id: 'ZDR-41', hash: 'abc123def456' }]);
  assert.deepEqual(orderMod.orderTags('no tags here'), []);
});

test('validateOrderShape rejects malformed orders', () => {
  assert.ok(orderMod.validateOrderShape({ id: 'A' }).some((e) => e.includes('done_when')));
  assert.ok(orderMod.validateOrderShape({ id: 'A', done_when: [{ type: 'files' }] }).some((e) => e.includes('expect')));
  assert.ok(orderMod.validateOrderShape({ id: 'A', done_when: [{ type: 'magic' }] }).some((e) => e.includes('unknown type')));
  assert.deepEqual(orderMod.validateOrderShape({ id: 'A', done_when: [{ type: 'command', cmd: 'true' }] }), []);
});

function bundle(root, wave, orders) {
  return {
    file: path.join(root, 'wave.json'),
    wave,
    orders: orders.map((o) => ({ file: path.join(root, `${o.id}.json`), hash: o.__hash || 'h1', order: o, rel: `${o.id}.json` })),
  };
}

const CTX = {
  root: '/x',
  config: { base: 'main' },
  factsFor: () => ({ changed: [], deleted: [] }),
};

test('reconcile: done order with evidence passes; open needs a reason', () => {
  const order = { id: 'A', dispatch: 'parent', done_when: [{ type: 'command', cmd: 'true' }] };
  const rec = orderMod.reconcile({
    ...CTX,
    waveBundle: bundle('/x', { status: 'complete' }, [order]),
    ledger: ledger([['2026-12-12T10:00:00Z', 'Bash', 'true']]),
    report: { orders: [{ id: 'A', status: 'done' }] },
  });
  assert.deepEqual(rec.invariant, []);
  assert.deepEqual(rec.completeness, []);

  const recOpen = orderMod.reconcile({
    ...CTX,
    waveBundle: bundle('/x', { status: 'complete' }, [order]),
    ledger: [],
    report: { orders: [{ id: 'A', status: 'open' }] },
  });
  assert.ok(recOpen.invariant.some((f) => f.includes('declared open without a reason')));
});

test('reconcile: unaccounted order blocks only when the wave claims complete', () => {
  const order = { id: 'A', dispatch: 'parent', done_when: [{ type: 'command', cmd: 'true' }] };
  const base = { ...CTX, ledger: [], report: {} };
  const inProgress = orderMod.reconcile({ ...base, waveBundle: bundle('/x', { status: 'in_progress' }, [order]) });
  assert.deepEqual(inProgress.invariant, []);
  assert.equal(inProgress.completeness.length, 1);

  const complete = orderMod.reconcile({ ...base, waveBundle: bundle('/x', { status: 'complete' }, [order]) });
  assert.equal(complete.completeness.length, 1);
});

test('reconcile: naked dispatch blocked, scout declaration accepted', () => {
  const dispatch = { ts: 't', tool: 'Agent', agent_id: 'agent_1', title: 'scout', order_tags: [] };
  const naked = orderMod.reconcile({
    ...CTX, waveBundle: bundle('/x', { status: 'in_progress' }, []), ledger: [dispatch], report: {},
  });
  assert.ok(naked.invariant.some((f) => f.startsWith('naked dispatch')));

  const scouted = orderMod.reconcile({
    ...CTX,
    waveBundle: bundle('/x', { status: 'in_progress' }, []),
    ledger: [dispatch],
    report: { subagents: [{ agent_id: 'agent_1', role: 'scout' }] },
  });
  assert.deepEqual(scouted.invariant, []);
});

test('reconcile: order hash must match what the dispatch was handed', () => {
  const order = { id: 'A', dispatch: 'subagent', done_when: [{ type: 'report', require: 'subagent_verified' }] };
  const dispatch = {
    ts: 't', tool: 'Agent', agent_id: 'agent_1', title: 'card A',
    order_tags: [{ id: 'A', hash: 'oldhash' }],
  };
  const report = {
    orders: [{ id: 'A', status: 'done' }],
    subagents: [{ order: 'A', verified_by: 'parent' }],
  };
  const rec = orderMod.reconcile({
    ...CTX,
    waveBundle: bundle('/x', { status: 'complete' }, [Object.assign(order, { __hash: 'newhash' })]),
    ledger: [dispatch],
    report,
  });
  assert.ok(rec.invariant.some((f) => f.includes('order changed after dispatch')));
});

test('reconcile: subagent order claimed done must have been dispatched', () => {
  const order = { id: 'A', dispatch: 'subagent', done_when: [{ type: 'report', require: 'subagent_verified' }] };
  const rec = orderMod.reconcile({
    ...CTX,
    waveBundle: bundle('/x', { status: 'complete' }, [order]),
    ledger: [],
    report: { orders: [{ id: 'A', status: 'done' }], subagents: [{ order: 'A', verified_by: 'parent' }] },
  });
  assert.ok(rec.invariant.some((f) => f.includes('never dispatched')));
});

test('evaluateOrder: files clause with any and all modes', () => {
  const facts = { changed: ['app-new/a.vue', 'app-new/b.vue', 'docs/x.md'], deleted: [] };
  const any = orderMod.evaluateOrder(
    { id: 'A', done_when: [{ type: 'files', expect: ['app-new/settings/**', 'docs/**'] }] },
    { facts, ledger: [], report: null }
  );
  assert.equal(any.ok, true); // docs/** hit even though settings/** is not

  const all = orderMod.evaluateOrder(
    { id: 'A', done_when: [{ type: 'files', expect: ['app-new/settings/**', 'docs/**'], mode: 'all' }] },
    { facts, ledger: [], report: null }
  );
  assert.equal(all.ok, false);

  const none = orderMod.evaluateOrder(
    { id: 'A', done_when: [{ type: 'files', expect: ['elsewhere/**'] }] },
    { facts, ledger: [], report: null }
  );
  assert.equal(none.ok, false);
});

test('loadWave returns null without a manifest', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-wave-'));
  assert.equal(orderMod.loadWave(dir, {}), null);
});
