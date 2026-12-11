'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const cfg = require('../lib/config');

function tmpRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-cfg-'));
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 't@t'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 't'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'README.md'), 'x\n');
  execFileSync('git', ['add', '-A'], { cwd: dir });
  execFileSync('git', ['commit', '-qm', 'init'], { cwd: dir });
  return dir;
}

const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
const gitFail = () => {
  throw new Error('git unavailable');
};

test('unarmed without drift.json, package.json, or git', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-cfg-'));
  const loaded = cfg.load(dir, { git: gitFail });
  assert.equal(loaded.mode, 'unarmed');
  assert.equal(loaded.armed, false);
});

test('unarmed when git is missing even with package.json', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-cfg-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x' }));
  const loaded = cfg.load(dir, { git: gitFail });
  assert.equal(loaded.mode, 'defaults');
  assert.equal(loaded.armed, false);
});

test('defaults mode arms on package.json and pulls verify from scripts', () => {
  const dir = tmpRepo();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { verify: 'node v.js' } }));
  const loaded = cfg.load(dir, { git });
  assert.equal(loaded.mode, 'defaults');
  assert.equal(loaded.armed, true);
  assert.equal(loaded.config.verify, 'npm run verify');
  assert.equal(loaded.verifyMissing, false);
});

test('defaults mode with no verify script flags verifyMissing', () => {
  const dir = tmpRepo();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x' }));
  const loaded = cfg.load(dir, { git });
  assert.equal(loaded.mode, 'defaults');
  assert.equal(loaded.verifyMissing, true);
});

test('config mode reads drift.json and honors null verify', () => {
  const dir = tmpRepo();
  fs.mkdirSync(path.join(dir, '.zcode'));
  fs.writeFileSync(
    path.join(dir, '.zcode', 'drift.json'),
    JSON.stringify({ verify: null, base: 'main', allowed_paths: ['src/**'], ports: [3000, 43100] })
  );
  const loaded = cfg.load(dir, { git });
  assert.equal(loaded.mode, 'config');
  assert.equal(loaded.config.verify, null);
  assert.deepEqual(loaded.config.allowed_paths, ['src/**']);
  assert.deepEqual(loaded.config.ports, [3000, 43100]);
  assert.equal(loaded.config.base, 'main');
  assert.equal(loaded.config.timeout_seconds, 600); // default
});

test('base falls back to main when origin/main is missing', () => {
  const dir = tmpRepo();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({}));
  const loaded = cfg.load(dir, { git });
  assert.equal(loaded.config.base, 'main');
});

test('invalid drift.json still counts as config mode with defaults', () => {
  const dir = tmpRepo();
  fs.mkdirSync(path.join(dir, '.zcode'));
  fs.writeFileSync(path.join(dir, '.zcode', 'drift.json'), '{ not json');
  const loaded = cfg.load(dir, { git });
  assert.equal(loaded.mode, 'config');
  assert.equal(loaded.armed, true);
  assert.deepEqual(loaded.config.allowed_paths, []); // defaults survive
});

test('empty or non-string verify and fast normalize to null', () => {
  const dir = tmpRepo();
  fs.mkdirSync(path.join(dir, '.zcode'));
  fs.writeFileSync(
    path.join(dir, '.zcode', 'drift.json'),
    JSON.stringify({ verify: '   ', fast: 42 })
  );
  const loaded = cfg.load(dir, { git });
  assert.equal(loaded.config.verify, null);
  assert.equal(loaded.config.fast, null);
});
