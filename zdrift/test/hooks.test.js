'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const BIN = path.join(ROOT, 'bin', 'zdrift');
const HOOKS = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'));

test('hooks spawn through node, not the execute bit', () => {
  // A host may materialize the plugin cache without +x (seen in the field);
  // the interpreter invocation must not depend on it.
  for (const [event, groups] of Object.entries(HOOKS.hooks)) {
    for (const group of groups) {
      for (const h of group.hooks) {
        assert.equal(h.type, 'process', `${event} uses a process hook`);
        assert.equal(h.command, '/usr/bin/env', `${event} spawns env`);
        assert.equal(h.args[0], 'node', `${event} invokes node`);
        assert.match(h.args[1], /\$\{ZCODE_PLUGIN_ROOT\}\/bin\/zdrift$/, `${event} targets the bin`);
      }
    }
  }
  assert.deepEqual(HOOKS.hooks.Stop[0].hooks[0].args.slice(2), ['hook', 'Stop', '--block']);
});

test('source binary keeps its shebang and execute bit', () => {
  assert.equal(fs.readFileSync(BIN, 'utf8').startsWith('#!/usr/bin/env node'), true);
  fs.accessSync(BIN, fs.constants.X_OK);
});

test('binary runs identically via direct exec and via node', () => {
  const payload = JSON.stringify({ session_id: 'sess_spawn', cwd: os.tmpdir() });
  const viaNode = require('node:child_process').spawnSync('/usr/bin/env', ['node', BIN, 'hook', 'SessionStart'], {
    input: payload,
    encoding: 'utf8',
    env: { ...process.env, ZDRIFT_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-spawn-')) },
  });
  assert.equal(viaNode.status, 0, viaNode.stderr);
  assert.equal(viaNode.stdout.trim(), ''); // hooks stay quiet on stdout

  const direct = execFileSync(BIN, ['hook', 'SessionStart'], {
    input: payload,
    encoding: 'utf8',
    env: { ...process.env, ZDRIFT_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'zdrift-spawn-')) },
  });
  assert.equal(direct.trim(), '');
});
