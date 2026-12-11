'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { matchPattern, matchAny } = require('../lib/glob');

test('double star matches any depth', () => {
  assert.equal(matchPattern('app-new/**', 'app-new/app/pages/index.vue'), true);
  assert.equal(matchPattern('app-new/**', 'app-new/deep/nested/file.js'), true);
  assert.equal(matchPattern('app-new/**', 'app-new'), true);
  assert.equal(matchPattern('app-new/**', 'other/file.js'), false);
  assert.equal(matchPattern('**/*.test.*', 'a/b/c/thing.test.js'), true);
  assert.equal(matchPattern('**/tests/**', 'src/tests/helper.js'), true);
});

test('single star stays within a segment', () => {
  assert.equal(matchPattern('docs/*', 'docs/intro.md'), true);
  assert.equal(matchPattern('docs/*', 'docs/sub/intro.md'), false);
  assert.equal(matchPattern('*.log', 'debug.log'), true);
});

test('slashless patterns match the basename at any depth', () => {
  assert.equal(matchPattern('CODEOWNERS', 'CODEOWNERS'), true);
  assert.equal(matchPattern('CODEOWNERS', 'docs/CODEOWNERS'), true);
  assert.equal(matchPattern('CODEOWNERS', 'docs/CODEOWNERS.md'), false);
  assert.equal(matchPattern('*.pid', 'run/server.pid'), true);
});

test('anchored patterns stay at the root', () => {
  assert.equal(matchPattern('.github/workflows/**', '.github/workflows/ci.yml'), true);
  assert.equal(matchPattern('.github/workflows/**', 'docs/ci.yml'), false);
});

test('trailing slash matches everything inside the directory', () => {
  assert.equal(matchPattern('docs/', 'docs/a.md'), true);
  assert.equal(matchPattern('docs/', 'docs/sub/b.md'), true);
  assert.equal(matchPattern('docs/', 'other/a.md'), false);
  assert.equal(matchPattern('docs/', 'docs'), true);
});

test('question mark matches one character', () => {
  assert.equal(matchPattern('file?.txt', 'file1.txt'), true);
  assert.equal(matchPattern('file?.txt', 'file12.txt'), false);
  assert.equal(matchPattern('file?.txt', 'file/.txt'), false);
});

test('regex metacharacters in patterns are literal', () => {
  assert.equal(matchPattern('a+b.c', 'a+b.c'), true);
  assert.equal(matchPattern('a+b.c', 'aabbcc'), false);
});

test('matchAny over lists', () => {
  const patterns = ['app-new/**', 'docs/**', 'drift-report.json'];
  assert.equal(matchAny(patterns, 'app-new/x.js'), true);
  assert.equal(matchAny(patterns, 'drift-report.json'), true);
  assert.equal(matchAny(patterns, 'src/x.js'), false);
  assert.equal(matchAny([], 'anything'), false);
});
