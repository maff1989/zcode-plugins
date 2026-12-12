'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const procmini = require('../lib/procmini');

// A pid that certainly exists during the run and is neither pid 1, self, nor
// (with the ancestor walk disabled in fixtures) guarded: the test runner.
const LIVE_PID = process.ppid;

function tmpRoot() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zstate-procmini-')));
}

test('parseLsofListeners: IPv4, IPv6 and host NAME forms', () => {
  const fixture = [
    'node     4242 matthew  20u  IPv4  0xtcp4  0t0  TCP *:3000 (LISTEN)',
    'node     4243 matthew  21u  IPv6  0xtcp6  0t0  TCP [::1]:8080 (LISTEN)',
    'nginx    4244 nobody   22u  IPv4  0xtcp7  0t0  TCP 127.0.0.1:5432 (LISTEN)',
    'node     4245 matthew  23u  IPv4  0xtcp8  0t0  TCP 10.0.0.2:9999->10.0.0.1:80 (ESTABLISHED)',
    '',
  ].join('\n');
  const out = procmini.parseLsofListeners(fixture);
  assert.deepStrictEqual(out, [
    { command: 'node', pid: 4242, port: 3000 },
    { command: 'node', pid: 4243, port: 8080 },
    { command: 'nginx', pid: 4244, port: 5432 },
  ]);
});

test('parseLsofListeners: empty and garbage input', () => {
  assert.deepStrictEqual(procmini.parseLsofListeners(''), []);
  assert.deepStrictEqual(procmini.parseLsofListeners('COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME'), []);
  assert.deepStrictEqual(procmini.parseLsofListeners(null), []);
});

test('parseLsofCwd: p/n pairs', () => {
  const fixture = ['p4242', 'n/Users/me/proj', 'p4243', 'n/Users/me/proj/sub', 'p4244', ''].join('\n');
  const out = procmini.parseLsofCwd(fixture);
  assert.deepStrictEqual(out, [
    { pid: 4242, cwd: '/Users/me/proj' },
    { pid: 4243, cwd: '/Users/me/proj/sub' },
  ]);
});

test('parseSsListeners: users:(("cmd",pid=N,fd=M)) form', () => {
  const fixture = [
    'State  Recv-Q Send-Q Local Address:Port  Peer Address:Port Process',
    'LISTEN 0      511        0.0.0.0:3000       0.0.0.0:*      users:(("node",pid=4242,fd=20))',
    'LISTEN 0      4096       [::1]:8080          [::]:*         users:(("vite",pid=4243,fd=18))',
    'LISTEN 0      128        0.0.0.0:22          0.0.0.0:*',
    '',
  ].join('\n');
  const out = procmini.parseSsListeners(fixture);
  assert.deepStrictEqual(out, [
    { port: 3000, command: 'node', pid: 4242 },
    { port: 8080, command: 'vite', pid: 4243 },
    { port: 22, command: '(unknown)', pid: null },
  ]);
});

test('scan: keeps worktree processes and their listeners, drops pid 1, dead pids, and outside-cwd pids', () => {
  const root = tmpRoot();
  const lsofCwd = [
    `p${LIVE_PID}`,
    `n${root}`,
    'p1',
    `n${root}`, // pid 1: always guarded
    'p99999999',
    `n${root}`, // dead by check time (above the pid ceiling)
    'p424242',
    '/some/other/dir', // malformed: no n line follows its p line
    'p424243',
    `n${root}elsewhere`, // sibling path, outside the worktree
    '',
  ].join('\n');
  const lsofListeners = `node   ${LIVE_PID} u  20u  IPv4  0x1  0t0  TCP *:3000 (LISTEN)\n`;
  const psOut = `${LIVE_PID} node /x/server.js`;

  const exec = (file, args) => {
    const a = args.join(' ');
    if (file === '/usr/sbin/lsof') {
      if (a.includes('-iTCP')) return lsofListeners;
      return lsofCwd;
    }
    if (file === '/bin/ps') {
      if (a.includes('ppid=')) throw new Error('no ancestor walk in fixture');
      return psOut;
    }
    throw new Error(`unexpected call ${file} ${a}`);
  };

  const out = procmini.scan({ worktree: root, exec, platform: 'darwin' });
  assert.deepStrictEqual(out.processes, [{ pid: LIVE_PID, cwd: root, command: 'node /x/server.js' }]);
  assert.deepStrictEqual(out.listeners, [{ pid: LIVE_PID, port: 3000, command: 'node' }]);
});

test('scan: scanner failure degrades to empty arrays', () => {
  const out = procmini.scan({ worktree: tmpRoot(), exec: () => { throw new Error('boom'); }, platform: 'darwin' });
  assert.deepStrictEqual(out, { listeners: [], processes: [] });
});

test('scan: no worktree, no results', () => {
  assert.deepStrictEqual(procmini.scan({}), { listeners: [], processes: [] });
  assert.deepStrictEqual(procmini.scan({ worktree: '' }), { listeners: [], processes: [] });
});
