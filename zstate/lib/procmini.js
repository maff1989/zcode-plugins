'use strict';

// Vendored minimal subset of zdrift lib/proc.js (provenance: maff1989-plugins zdrift 0.2.0)
//
// Process and port discovery for one worktree.
// darwin: lsof for cwd scans and TCP listeners.
// linux:  /proc/<pid>/cwd readlinks and `ss -ltnp` for listeners.
//
// Safety: candidates never include PID 1, the calling process, or its
// ancestors. Pids that died between listing and the liveness check are
// dropped. Every external call is wrapped: a scanner failure degrades to
// empty arrays, never a thrown error.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const LSOF = '/usr/sbin/lsof';

// Commands that are never report artifacts: ZCode tooling (including wrapper
// shells whose command line embeds a zcode invocation) and this scan's own
// helpers. Matched against the full command line.
const PROTECTED_COMMAND_RE =
  /(^|[\/\s])zcode(-cli)?(\s|$)|ZCode\.app|(^|[\/\s])lsof(\s|$)|(^|[\/\s])ps(\s|$)|(^|[\/\s])ss -ltnp/;

function isProtectedCommand(command) {
  return typeof command === 'string' && PROTECTED_COMMAND_RE.test(command);
}

function makeRunner(opts = {}) {
  return (
    opts.exec ||
    ((file, args) =>
      execFileSync(file, args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 15000,
        maxBuffer: 16 * 1024 * 1024,
      }))
  );
}

// Pids that must never be reported: pid 1, self, and the ancestor chain of
// self (the ZCode host, shells, terminals).
function protectedPids(opts = {}) {
  const exec = makeRunner(opts);
  const platform = opts.platform || process.platform;
  const self = process.pid;
  const guarded = new Set([1, self]);

  let cur = self;
  for (let i = 0; i < 64; i++) {
    let ppid = 0;
    try {
      if (platform === 'linux') {
        const stat = fs.readFileSync(`/proc/${cur}/stat`, 'utf8');
        // Field 4 (ppid) follows the comm field, which may contain spaces.
        const m = stat.match(/\) \S+ \S+ (\d+)/);
        ppid = m ? Number(m[1]) : 0;
      } else {
        ppid = Number(exec('/bin/ps', ['-o', 'ppid=', '-p', String(cur)]).trim());
      }
    } catch {
      ppid = 0;
    }
    if (!ppid || guarded.has(ppid)) break;
    guarded.add(ppid);
    cur = ppid;
  }

  return guarded;
}

function alive(pid) {
  if (pid === null || pid === undefined || !Number.isFinite(Number(pid))) return false;
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM'; // exists but not ours to signal
  }
}

// ---- parsers (exported for unit tests with fixture output) ----

// lsof -a -u <uid> -d cwd -Fn  ->  [{ pid, cwd }]
function parseLsofCwd(text) {
  const out = [];
  let pid = null;
  for (const line of String(text).split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid !== null) {
      out.push({ pid, cwd: line.slice(1) });
      pid = null;
    }
  }
  return out;
}

// lsof -nP -iTCP -sTCP:LISTEN  ->  [{ pid, port, command }]
// NAME may be IPv4 (`*:3000`), IPv6 (`[::1]:3000`), or a resolved host.
function parseLsofListeners(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const m = line.match(/^(\S+)\s+(\d+)\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+.*?:(\d+)\s+\(LISTEN\)/);
    if (m) out.push({ command: m[1], pid: Number(m[2]), port: Number(m[3]) });
  }
  return out;
}

// ss -ltnp  ->  [{ pid, port, command }]
function parseSsListeners(text) {
  const out = [];
  for (const line of String(text).split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    const local = cols[3];
    const portMatch = local.match(/:(\d+)$/);
    if (!portMatch) continue;
    const procMatch = line.match(/users:\(\("([^"]+)",pid=(\d+)/);
    out.push({
      port: Number(portMatch[1]),
      command: procMatch ? procMatch[1] : '(unknown)',
      pid: procMatch ? Number(procMatch[2]) : null,
    });
  }
  return out;
}

// ---- scanners ----

function psCommands(pids, opts = {}) {
  const exec = makeRunner(opts);
  const map = new Map();
  const wanted = (pids || []).filter((p) => Number.isFinite(p));
  if (!wanted.length) return map;
  try {
    const out = exec('/bin/ps', ['-o', 'pid=,command=', '-p', wanted.join(',')]);
    for (const line of out.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(.*)$/);
      if (m) map.set(Number(m[1]), m[2]);
    }
  } catch {
    // ps failed; entries keep their unknown-command fallback
  }
  return map;
}

function scanCwdDarwin(worktree, opts = {}) {
  const exec = makeRunner(opts);
  const out = exec(LSOF, ['-a', '-u', String(opts.uid ?? os.userInfo().uid), '-d', 'cwd', '-Fn']);
  return parseLsofCwd(out)
    .filter((e) => e.cwd === worktree || e.cwd.startsWith(worktree + path.sep))
    .map((e) => ({ pid: e.pid, cwd: e.cwd }));
}

function scanCwdLinux(worktree, opts = {}) {
  const out = [];
  let pids = [];
  try {
    pids = fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n));
  } catch {
    return out;
  }
  for (const pidStr of pids) {
    try {
      const cwd = fs.realpathSync(`/proc/${pidStr}/cwd`);
      if (cwd === worktree || cwd.startsWith(worktree + path.sep)) {
        let cmd = '(unknown)';
        try {
          cmd = fs.readFileSync(`/proc/${pidStr}/cmdline`, 'utf8').split('\0').filter(Boolean).join(' ');
        } catch {
          // cmdline unreadable (permissions); keep the entry
        }
        out.push({ pid: Number(pidStr), cwd, command: cmd });
      }
    } catch {
      // gone or not readable
    }
  }
  return out;
}

function scanAllListeners(opts = {}) {
  const exec = makeRunner(opts);
  const platform = opts.platform || process.platform;
  try {
    if (platform === 'linux') {
      // Path varies across distros (usrmerge); try the usual spellings, then PATH.
      for (const ss of ['/usr/sbin/ss', '/usr/bin/ss', '/bin/ss', 'ss']) {
        try {
          return parseSsListeners(exec(ss, ['-ltnp']));
        } catch {
          // try the next path
        }
      }
      return [];
    }
    return parseLsofListeners(exec(LSOF, ['-nP', '-iTCP', '-sTCP:LISTEN']));
  } catch {
    return [];
  }
}

// scan({ worktree }) -> { processes: [{ pid, cwd, command }],
//                         listeners: [{ pid, port, command }] }
//
// Only activity from this worktree is reported: processes whose cwd is the
// worktree or inside it, and listeners whose owning pid has its cwd there.
// A listener with no visible pid cannot be tied to the worktree, so it is
// omitted rather than guessed at.
function scan(opts = {}) {
  try {
    const worktree = opts.worktree ? fs.realpathSync(opts.worktree) : null;
    if (!worktree) return { listeners: [], processes: [] };
    const platform = opts.platform || process.platform;
    const exec = makeRunner(opts);
    const guarded = protectedPids(opts);

    const cwdHits = platform === 'linux' ? scanCwdLinux(worktree, opts) : scanCwdDarwin(worktree, opts);

    const processes = cwdHits
      .filter((e) => !guarded.has(e.pid))
      .filter((e) => alive(e.pid))
      .map((e) => ({ pid: e.pid, cwd: e.cwd, command: e.command || '(unknown)' }));
    const commands = psCommands(
      processes.filter((e) => e.command === '(unknown)').map((e) => e.pid),
      opts,
    );
    for (const p of processes) {
      if (p.command === '(unknown)' && commands.has(p.pid)) p.command = commands.get(p.pid);
    }

    const inWorktree = new Set(processes.map((p) => p.pid));
    const listeners = scanAllListeners(opts)
      .filter((l) => l.pid !== null && inWorktree.has(l.pid))
      .filter((l) => !guarded.has(l.pid) && alive(l.pid))
      .map((l) => ({ pid: l.pid, port: l.port, command: l.command }));

    return {
      processes: processes.filter((p) => !isProtectedCommand(p.command)),
      listeners: listeners.filter((l) => !isProtectedCommand(l.command)),
    };
  } catch {
    return { listeners: [], processes: [] };
  }
}

module.exports = {
  scan,
  protectedPids,
  alive,
  isProtectedCommand,
  parseLsofCwd,
  parseLsofListeners,
  parseSsListeners,
};
