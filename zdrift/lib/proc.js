'use strict';

// Process and port discovery.
//
// darwin: lsof for cwd scans and TCP listeners.
// linux:  /proc/<pid>/cwd readlinks and `ss -ltnp` for listeners.
//
// Safety: candidates never include PID 1, the calling process, its
// ancestors, or its direct children (scan helpers like lsof itself).

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const LSOF = '/usr/sbin/lsof';

// Commands that are never drift artifacts: ZCode tooling (including wrapper
// shells whose command line embeds a zcode invocation) and this scan's own
// helpers. Matched against the full command line.
const PROTECTED_COMMAND_RE =
  /(^|[\/\s])zcode(-cli)?(\s|$)|ZCode\.app|(^|[\/\s])lsof(\s|$)|(^|[\/\s])ps(\s|$)|(^|[\/\s])ss -ltnp/;

function isProtectedCommand(command) {
  return typeof command === 'string' && PROTECTED_COMMAND_RE.test(command);
}

function makeRunner(opts = {}) {
  const exec = opts.exec || ((file, args) => execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }));
  return exec;
}

function protectedPids(opts = {}) {
  const exec = makeRunner(opts);
  const platform = opts.platform || process.platform;
  const self = process.pid;
  const guarded = new Set([1, self]);

  // Ancestors of self: the ZCode process, shells, terminals.
  let cur = self;
  for (let i = 0; i < 64; i++) {
    let ppid = 0;
    try {
      if (platform === 'linux') {
        const stat = fs.readFileSync(`/proc/${cur}/stat`, 'utf8');
        // Field 4 (ppid) follows the comm field which may contain spaces.
        const m = stat.match(/\) \S+ \S+ (\d+)/);
        ppid = m ? Number(m[1]) : 0;
      } else {
        ppid = Number(exec('/bin/ps', ['-o', 'ppid=', '-p', String(cur)]).trim());
      }
    } catch {
      ppid = 0;
    }
    if (!ppid || ppid === 1 || guarded.has(ppid)) break;
    guarded.add(ppid);
    cur = ppid;
  }

  // Direct children of self: transient scan helpers (lsof, ps, git).
  try {
    const children = platform === 'linux' ? fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)) : [];
    for (const pid of children) {
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
        const m = stat.match(/\) \S+ \S+ (\d+)/);
        if (m && Number(m[1]) === self) guarded.add(Number(pid));
      } catch {
        // process exited
      }
    }
  } catch {
    // /proc unavailable
  }

  return guarded;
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

function psInfo(pids, opts = {}) {
  const exec = makeRunner(opts);
  const map = new Map();
  if (!pids || !pids.length) return map;
  const alive = pids.filter((p) => p !== null && Number.isFinite(p));
  if (!alive.length) return map;
  try {
    const out = exec('/bin/ps', ['-o', 'pid=,ppid=,command=', '-p', alive.join(',')]);
    for (const line of out.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
      if (m) map.set(Number(m[1]), { ppid: Number(m[2]), command: m[3] });
    }
  } catch {
    // ps failed; fall back to unknown commands
  }
  return map;
}

function scanCwdDarwin(worktree, opts = {}) {
  const exec = makeRunner(opts);
  const out = exec(LSOF, ['-a', `-u`, String(opts.uid ?? os.userInfo().uid), '-d', 'cwd', '-Fn']);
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
          // cmdline unreadable (permissions); keep the entry with unknown command
        }
        out.push({ pid: Number(pidStr), cwd, command: cmd });
      }
    } catch {
      // gone or not readable
    }
  }
  return out;
}

function scanListeners(ports, opts = {}) {
  const exec = makeRunner(opts);
  const platform = opts.platform || process.platform;
  if (!ports || !ports.length) return [];
  const wanted = new Set(ports.map(Number));
  let found = [];
  try {
    if (platform === 'linux') {
      // Path varies across distros (usrmerge); try the usual spellings.
      const candidates = ['/usr/sbin/ss', '/usr/bin/ss', '/bin/ss', 'ss'];
      let out = null;
      for (const ss of candidates) {
        try {
          out = exec(ss, ['-ltnp'], opts);
          break;
        } catch {
          // try the next path
        }
      }
      found = out === null ? [] : parseSsListeners(out);
    } else {
      found = parseLsofListeners(exec(LSOF, ['-nP', '-iTCP', '-sTCP:LISTEN']));
    }
  } catch {
    return [];
  }
  return found.filter((l) => wanted.has(l.port));
}

// scan({ worktree, ports }) -> { processes: [{pid, command, cwd}],
//                                 listeners: [{pid, port, command}] }
function alive(pid) {
  if (pid === null || !Number.isFinite(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM'; // exists but not ours to signal
  }
}

function scan(opts = {}) {
  const platform = opts.platform || process.platform;
  const guarded = protectedPids(opts);

  let cwdHits = platform === 'linux' ? scanCwdLinux(opts.worktree, opts) : scanCwdDarwin(opts.worktree, opts);

  const pids = cwdHits.map((e) => e.pid).filter((p) => !guarded.has(p));
  const info = psInfo(pids, opts);

  // Every live process with a cwd inside the worktree is reported, minus the
  // guarded set and protected commands (ZCode tooling, scan helpers).
  // Transient pipeline members can appear when zdrift check is piped through
  // other tools; the Stop hook itself is never piped, so enforcement is
  // unaffected. Dead pids caught by the lsof race are dropped.
  const processes = cwdHits
    .filter((e) => !guarded.has(e.pid))
    .filter((e) => alive(e.pid))
    .map((e) => ({ pid: e.pid, cwd: e.cwd, command: e.command || (info.get(e.pid) || {}).command || '(unknown)' }))
    .filter((e) => !isProtectedCommand(e.command));

  // Listeners without a visible pid stay in the report (the port is
  // configured, so the listener matters) but can never be kill candidates.
  const listeners = scanListeners(opts.ports, opts)
    .filter((l) => l.pid === null || (!guarded.has(l.pid) && alive(l.pid)))
    .filter((l) => !isProtectedCommand(l.command));

  return { processes, listeners };
}

module.exports = {
  scan,
  protectedPids,
  isProtectedCommand,
  parseLsofCwd,
  parseLsofListeners,
  parseSsListeners,
};
