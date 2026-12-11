'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const proc = require('../lib/proc');

// Fixture output captured from the real tools; parsers must be pure.

test('parseLsofCwd parses p/n pairs', () => {
  const fixture = ['p1234', 'n/Users/x/proj', 'p5678', 'n/tmp/other', 'p9', 'f.cwd', 'n/tmp/proj/server'].join('\n');
  const out = proc.parseLsofCwd(fixture);
  assert.deepEqual(out, [
    { pid: 1234, cwd: '/Users/x/proj' },
    { pid: 5678, cwd: '/tmp/other' },
    { pid: 9, cwd: '/tmp/proj/server' },
  ]);
});

test('parseLsofListeners extracts command, pid, and port', () => {
  const fixture = [
    'COMMAND   PID USER   FD   TYPE   DEVICE SIZE/OFF NODE NAME',
    'node    12345 matt   21u  IPv4 0x1234      0t0  TCP *:43100 (LISTEN)',
    'ruby    99999 matt   10u  IPv6 0x5678      0t0  TCP *:3000 (LISTEN)',
    'node    12345 matt   22u  IPv4 0x9abc      0t0  TCP localhost:5432->localhost:9999 (ESTABLISHED)',
  ].join('\n');
  const out = proc.parseLsofListeners(fixture);
  assert.deepEqual(out, [
    { command: 'node', pid: 12345, port: 43100 },
    { command: 'ruby', pid: 99999, port: 3000 },
  ]);
});

test('parseSsListeners handles the linux format', () => {
  const fixture = [
    'State  Recv-Q Send-Q Local Address:Port  Peer Address:PortProcess',
    'LISTEN 0      511        *:43100            *:*users:(("node",pid=4242,fd=18))',
    'LISTEN 0      128    0.0.0.0:22             0.0.0.0:*',
    'LISTEN 0      10         [::]:3000           [::]:*users:(("ruby",pid=77,fd=9))',
  ].join('\n');
  const out = proc.parseSsListeners(fixture);
  assert.deepEqual(out, [
    { port: 43100, command: 'node', pid: 4242 },
    { port: 22, command: '(unknown)', pid: null },
    { port: 3000, command: 'ruby', pid: 77 },
  ]);
});

test('protectedPids guards pid 1, self, and ancestors', () => {
  const guarded = proc.protectedPids({ platform: 'linux' });
  assert.ok(guarded.has(1));
  assert.ok(guarded.has(process.pid));
});

test('isProtectedCommand matches zcode tooling inside wrapper commands', () => {
  // A headless launcher subshell embeds the whole invocation, including
  // "zcode -p ..."; it is host tooling, not a stray.
  assert.equal(
    proc.isProtectedCommand("/bin/zsh -c . '/x/snap.sh' && cd /tmp/repo && zcode -p 'hi' | grep -v x"),
    true
  );
  assert.equal(proc.isProtectedCommand('/usr/local/bin/zcode-cli'), true);
  assert.equal(proc.isProtectedCommand('node /tmp/repo/server.js'), false);
  assert.equal(proc.isProtectedCommand('node -e require(http)').valueOf(), false);
  assert.equal(proc.isProtectedCommand('/usr/sbin/lsof -nP -iTCP'), true);
});
