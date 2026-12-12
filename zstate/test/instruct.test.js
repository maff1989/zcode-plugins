'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const instruct = require('../lib/instruct');

function tmpdir(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

const noGit = { exec: () => { throw new Error('fatal: not a git repository'); } };

function writeTree(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
}

test('snapshotInstruct: AGENTS.md and SKILL.md files, posix keys', () => {
  const root = tmpdir('zstate-instr-');
  writeTree(root, {
    'AGENTS.md': 'agents v1',
    'skills/foo/SKILL.md': 'foo',
    'skills/foo/deep/SKILL.md': 'deep',
    'skills/not-a-skill.md': 'nope',
    'lib/code.js': 'code',
  });
  const snap = instruct.snapshotInstruct(root, noGit);
  assert.deepStrictEqual(Object.keys(snap).sort(), [
    'AGENTS.md',
    'skills/foo/SKILL.md',
    'skills/foo/deep/SKILL.md',
  ]);
  assert.strictEqual(snap['AGENTS.md'], instruct.sha256('agents v1'));
});

test('snapshotInstruct: .zcode/skills directory is honored too', () => {
  const root = tmpdir('zstate-instr-');
  writeTree(root, { '.zcode/skills/state-check/SKILL.md': 'hello' });
  const snap = instruct.snapshotInstruct(root, noGit);
  assert.deepStrictEqual(Object.keys(snap), ['.zcode/skills/state-check/SKILL.md']);
});

test('snapshotInstruct: SKILL.md collection capped at 20 across both skill dirs', () => {
  const root = tmpdir('zstate-instr-');
  const files = { 'AGENTS.md': 'agents' };
  for (let i = 0; i < 12; i++) files[`skills/a/skill-${i}/SKILL.md`] = `a${i}`;
  for (let i = 0; i < 12; i++) files[`skills/b/skill-${i}/SKILL.md`] = `b${i}`;
  writeTree(root, files);
  const snap = instruct.snapshotInstruct(root, noGit);
  const skillKeys = Object.keys(snap).filter((k) => k !== 'AGENTS.md');
  assert.strictEqual(skillKeys.length, 20);
});

test('snapshotInstruct: empty map when nothing trackable', () => {
  const root = tmpdir('zstate-instr-');
  assert.deepStrictEqual(instruct.snapshotInstruct(root, noGit), {});
});

test('changedFiles: added, removed, hash-changed', () => {
  const oldMap = { 'AGENTS.md': 'h1', 'skills/a/SKILL.md': 'h2', 'skills/gone/SKILL.md': 'h3' };
  const newMap = { 'AGENTS.md': 'h1b', 'skills/a/SKILL.md': 'h2', 'skills/new/SKILL.md': 'h4' };
  assert.deepStrictEqual(instruct.changedFiles(oldMap, newMap).sort(), [
    'AGENTS.md',
    'skills/gone/SKILL.md',
    'skills/new/SKILL.md',
  ]);
  assert.deepStrictEqual(instruct.changedFiles(oldMap, oldMap), []);
});

test('persist/load round-trip in a tmpdir', () => {
  const dir = tmpdir('zstate-instr-data-');
  const map = { 'AGENTS.md': 'abc', 'skills/x/SKILL.md': 'def' };
  assert.strictEqual(instruct.persist(dir, 'sess-1', map), true);
  assert.deepStrictEqual(instruct.load(dir, 'sess-1'), map);
  assert.strictEqual(instruct.load(dir, 'sess-missing'), null);
  assert.strictEqual(instruct.load(dir, null), null);
});

test('persist: prunes session dirs to the 20 most recent by mtime', () => {
  const dir = tmpdir('zstate-instr-prune-');
  const sessionsDir = path.join(dir, 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });
  const now = Date.now();
  for (let i = 0; i < 25; i++) {
    const name = `old-${String(i).padStart(2, '0')}`;
    fs.mkdirSync(path.join(sessionsDir, name), { recursive: true });
    fs.utimesSync(path.join(sessionsDir, name), new Date(now - (1000 + i) * 1000), new Date(now - (1000 + i) * 1000));
  }

  assert.strictEqual(instruct.persist(dir, 'new-session', { 'AGENTS.md': 'x' }), true);

  const left = fs.readdirSync(sessionsDir).sort();
  assert.strictEqual(left.length, 20);
  assert.ok(left.includes('new-session'), 'the just-written session survives');
  // old-00 carries the newest fake mtime, old-24 the oldest: the 6 oldest go.
  for (const i of [19, 20, 21, 22, 23, 24]) {
    assert.ok(!left.includes(`old-${String(i).padStart(2, '0')}`), `old-${String(i).padStart(2, '0')} pruned`);
  }
  assert.ok(left.includes('old-00'));
  assert.ok(left.includes('old-18'));
});
