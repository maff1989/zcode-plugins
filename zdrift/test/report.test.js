'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const reportMod = require('../lib/report');

const HEAD = '9d1c0e4aa11bb22cc33dd44ee55ff66aa77bb88c';

function baseReport() {
  return {
    session: 'sess_1',
    head: HEAD,
    base: 'main',
    verify: { cmd: 'npm run verify', exit: 0, duration_ms: 100 },
    files: ['app-new/app/pages/index.vue'],
    processes: [],
    open_items: [],
  };
}

const CTX = { head: HEAD, session: 'sess_1', changedFiles: ['app-new/app/pages/index.vue'], subagentsUsed: false };

test('accepts a valid report', () => {
  const v = reportMod.validate(baseReport(), CTX);
  assert.equal(v.ok, true);
  assert.deepEqual(v.errors, []);
});

test('missing required fields are errors', () => {
  const r = baseReport();
  delete r.files;
  delete r.head;
  const v = reportMod.validate(r, CTX);
  assert.equal(v.ok, false);
  assert.ok(v.errors.includes('missing field: files'));
  assert.ok(v.errors.includes('missing field: head'));
});

test('stale head is an error, short prefix is accepted', () => {
  const stale = baseReport();
  stale.head = '0000000aaa';
  assert.equal(reportMod.validate(stale, CTX).ok, false);

  const short7 = baseReport();
  short7.head = HEAD.slice(0, 7);
  assert.equal(reportMod.validate(short7, CTX).ok, true);

  const short4 = baseReport();
  short4.head = HEAD.slice(0, 4);
  const v = reportMod.validate(short4, CTX);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.startsWith('stale head')));
});

test('failed verify is an error', () => {
  const r = baseReport();
  r.verify.exit = 1;
  const v = reportMod.validate(r, CTX);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes('verify did not pass')));
});

test('files must match the diff in both directions', () => {
  const r = baseReport();
  r.files = [];
  const v = reportMod.validate(r, CTX);
  assert.equal(v.ok, false);
  assert.deepEqual(v.findings.missingFiles, ['app-new/app/pages/index.vue']);

  const extra = baseReport();
  extra.files = ['app-new/app/pages/index.vue', 'not/changed.js'];
  const v2 = reportMod.validate(extra, CTX);
  assert.equal(v2.ok, false);
  assert.deepEqual(v2.findings.extraFiles, ['not/changed.js']);
});

test('subagents required when the parent used the Agent tool', () => {
  const r = baseReport();
  const v = reportMod.validate(r, { ...CTX, subagentsUsed: true });
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes('subagents')));

  r.subagents = [{ id: 'agent_1', head: HEAD, verified_by: 'parent' }];
  assert.equal(reportMod.validate(r, { ...CTX, subagentsUsed: true }).ok, true);
});

test('session mismatch is an error', () => {
  const r = baseReport();
  const v = reportMod.validate(r, { ...CTX, session: 'sess_other' });
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.startsWith('session mismatch')));
});

test('boundary_test reason extraction', () => {
  assert.equal(reportMod.boundaryTestReason({}), null);
  assert.equal(reportMod.boundaryTestReason({ boundary_test: 'legacy suite retired' }), 'legacy suite retired');
  assert.equal(reportMod.boundaryTestReason({ boundary_test: { reason: 'moved' } }), 'moved');
  assert.equal(reportMod.boundaryTestReason({ boundary_test: { reason: '   ' } }), null);
});

test('readReport on missing file', () => {
  const r = reportMod.readReport('/nonexistent/drift-report.json');
  assert.equal(r.ok, false);
  assert.ok(r.errors[0].startsWith('report not found'));
});

test('docs-only context accepts verify null and rejects a verify object', () => {
  const r = baseReport();
  r.verify = null;
  const ctx = { ...CTX, docsOnly: true };
  assert.equal(reportMod.validate(r, ctx).ok, true);

  const withCmd = baseReport();
  const v = reportMod.validate(withCmd, ctx);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes('must be null for docs-only')));
});

test('repository with no commits accepts a null head', () => {
  const r = baseReport();
  r.head = null;
  const ctx = { ...CTX, head: null };
  assert.equal(reportMod.validate(r, ctx).ok, true);

  const claimed = baseReport();
  const v = reportMod.validate(claimed, ctx);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes('field head should be null')));
});
