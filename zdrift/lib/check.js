'use strict';

// The Stop-boundary checks: verify (evidence), processes, scope, report,
// and wave reconciliation. runChecks is pure-ish: git and process
// inspection are injectable for tests.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
const cfg = require('./config');
const proc = require('./proc');
const reportMod = require('./report');
const orderMod = require('./order');
const { matchAny } = require('./glob');

const TEST_FILE_PATTERNS = ['**/*.test.*', '**/*.spec.*', 'tests/**'];

function gitRunner(cwd) {
  return (args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

function gitLines(cwd, args, { keepWhitespace = false } = {}) {
  try {
    const out = gitRunner(cwd)(args)
      .split('\n')
      .map((l) => (keepWhitespace ? l.replace(/\r$/, '') : l.trim()))
      .filter((l) => l.trim() !== '');
    return out;
  } catch {
    return null;
  }
}

function normalizeCmd(cmd) {
  return String(cmd).replace(/\s+/g, ' ').trim();
}

// Spellings of the worktree a command line may reference: the physical root
// git reports (/private/tmp/x on macOS), the logical spelling ZCode was
// launched from (/tmp/x), and the cwd the caller passed.
function rootVariants(root, cwd) {
  const variants = new Set([root]);
  const logical = root.replace(/^\/private(?=\/)/, '');
  if (logical !== root) variants.add(logical);
  if (cwd) {
    const resolved = path.resolve(cwd);
    variants.add(resolved);
    const resolvedLogical = resolved.replace(/^\/private(?=\/)/, '');
    if (resolvedLogical !== resolved) variants.add(resolvedLogical);
  }
  return [...variants];
}

function gitFacts(root, base) {
  const head = (() => {
    const out = gitLines(root, ['rev-parse', 'HEAD']);
    return out ? out[0] : null;
  })();

  const changed = new Set();
  const deleted = new Set();

  if (base) {
    const ns = gitLines(root, ['diff', '--name-status', `${base}...HEAD`]);
    if (ns) {
      for (const line of ns) {
        const [status, file, renamedTo] = line.split('\t');
        if (!file) continue;
        if (status.startsWith('D')) deleted.add(file);
        changed.add(renamedTo || file);
      }
    }
  }

  // Porcelain keeps leading status columns; do not trim (a deleted file is " D path").
  // -uall lists untracked files individually instead of collapsed directories.
  const porcelain = gitLines(root, ['status', '--porcelain', '-uall'], { keepWhitespace: true });
  if (porcelain) {
    for (const line of porcelain) {
      const xy = line.slice(0, 2);
      let file = line.slice(3);
      const arrow = file.indexOf(' -> ');
      if (arrow !== -1) file = file.slice(arrow + 4);
      if (file.startsWith('"') && file.endsWith('"')) file = file.slice(1, -1);
      if (!file) continue;
      changed.add(file);
      if (xy.includes('D')) deleted.add(file);
    }
  }

  return { head, changed: [...changed], deleted: [...deleted] };
}

function runVerify(root, config) {
  const cmd = config.fast || config.verify;
  if (!cmd) return { skipped: true, reason: 'no verify command configured' };
  // The Stop hook itself is capped at 900 s by hooks.json; keep the verify
  // timeout below it so the check, not the runner, decides the outcome.
  const budget = Math.min(Number(config.timeout_seconds) || 600, 840);
  const started = Date.now();
  const res = spawnSync('/bin/sh', ['-c', cmd], {
    cwd: root,
    encoding: 'buffer',
    timeout: budget * 1000,
    maxBuffer: 32 * 1024 * 1024,
  });
  const duration = Date.now() - started;
  const output = Buffer.concat([res.stdout || Buffer.alloc(0), res.stderr || Buffer.alloc(0)]);
  return {
    cmd,
    exit: res.status === null ? null : res.status,
    timedOut: res.signal === 'SIGTERM' && res.status === null,
    failed_to_run: Boolean(res.error),
    error: res.error ? res.error.message : null,
    duration_ms: duration,
    sha256: crypto.createHash('sha256').update(output).digest('hex'),
    output_tail: output.toString('utf8').split('\n').slice(-5).join('\n').slice(0, 800),
  };
}

function ledgerBacksClaim(ledger, claimedCmd) {
  if (!claimedCmd) return { ok: false, reason: 'report has no verify.cmd' };
  const want = normalizeCmd(claimedCmd);
  if (want.length < 2) return { ok: false, reason: `verify.cmd is too short to check: "${claimedCmd}"` };
  const bashEvents = (ledger || []).filter((e) => e.tool === 'Bash');
  for (const e of bashEvents) {
    const ran = normalizeCmd(e.command || '');
    // Forward containment only: the command that really ran must include the
    // claimed command. The reverse direction would let an unrelated short
    // ledger entry (for example "true") back a claim like "npm run verify || true".
    if (ran.includes(want)) {
      if (e.exit_code === 0 && !e.truncated) return { ok: true, entry: e };
      return {
        ok: false,
        reason: `ledger Bash event for "${claimedCmd}" exited ${e.exit_code}${e.truncated ? ' with truncated output' : ''}`,
      };
    }
  }
  return { ok: false, reason: `claimed pass with no matching command in the ledger: "${claimedCmd}"` };
}

// runChecks({ cwd, session, paths, ledger, reportPath, scan })
function runChecks(opts) {
  const loaded = cfg.load(opts.cwd);
  const config = loaded.config;
  const result = {
    status: 'clean',
    armed: loaded.armed,
    mode: loaded.mode,
    root: loaded.root,
    head: null,
    base: config.base,
    verify: null,
    checks: [],
  };

  if (!loaded.armed) {
    result.status = 'unarmed';
    result.checks.push({
      name: 'arm',
      status: 'skip',
      items: [],
      detail: 'not a zdrift repo (no .zcode/drift.json, no package.json, or not a git repository)',
    });
    return result;
  }

  const facts = gitFacts(loaded.root, config.base);
  result.head = facts.head;

  const reportFile = opts.reportPath
    ? path.resolve(opts.cwd, opts.reportPath)
    : path.resolve(loaded.root, config.report);
  const reportRel = path.relative(loaded.root, reportFile);
  // zdrift's own report file is exempt from scope and files-agreement noise.
  const changedFiles = facts.changed.filter((f) => f !== reportRel);
  const deletedFiles = facts.deleted.filter((f) => f !== reportRel);

  const read = reportMod.readReport(reportFile);
  const report = read.report;
  const waveBundle = orderMod.loadWave(loaded.root, config);
  result.wave = waveBundle
    ? { file: waveBundle.file, status: waveBundle.wave.status, orders: waveBundle.orders.length }
    : null;

  // ---- 1. verify ----
  // Repo verification is owned by the repository standards and upstream CI.
  // zdrift validates the claim as ledger evidence (a clean, fresh run) and
  // executes a command itself only when verify_at_stop opts in, or when a
  // done_when command clause has no evidence.
  const docsOnly = config.verify === null && config.fast === null;
  const verifyCheck = { name: 'verify', status: 'pass', items: [], detail: '' };
  if (docsOnly && loaded.mode === 'config') {
    verifyCheck.status = 'skip';
    verifyCheck.detail = 'docs-only: verify is null in .zcode/drift.json';
    result.verify = { skipped: true };
  } else if (loaded.verifyMissing) {
    verifyCheck.status = 'skip';
    verifyCheck.detail =
      'no verify command configured; repository standards and CI own repo verification';
    result.verify = { skipped: true };
  } else if (config.verify_at_stop === true) {
    const ran = runVerify(loaded.root, config);
    result.verify = ran;
    if (ran.failed_to_run) {
      verifyCheck.status = 'fail';
      verifyCheck.detail = `${ran.cmd} could not run: ${ran.error}`;
    } else if (ran.exit !== 0) {
      verifyCheck.status = 'fail';
      verifyCheck.detail = ran.timedOut
        ? `${ran.cmd} timed out after ${Math.min(Number(config.timeout_seconds) || 600, 840)}s`
        : `${ran.cmd} exited ${ran.exit} (${ran.duration_ms} ms)`;
      if (ran.output_tail) verifyCheck.items.push(ran.output_tail);
    } else {
      verifyCheck.detail = `${ran.cmd} exited 0 (${ran.duration_ms} ms)`;
    }
    if (report && report.verify && report.verify.cmd) {
      const backed = ledgerBacksClaim(opts.ledger, report.verify.cmd);
      if (!backed.ok) {
        verifyCheck.status = 'fail';
        verifyCheck.detail += '; ' + backed.reason;
      }
    }
  } else {
    result.verify = { skipped: true, evidence_only: true };
    if (report && report.verify && report.verify.cmd) {
      const ev = orderMod.commandEvidence(opts.ledger, report.verify.cmd);
      if (ev.ok) {
        verifyCheck.detail = `evidence: "${report.verify.cmd}" ran clean and fresh in the ledger`;
      } else {
        verifyCheck.status = 'fail';
        verifyCheck.detail = `claim not backed: ${ev.reason}`;
      }
    } else {
      verifyCheck.status = 'skip';
      verifyCheck.detail = 'no verify claim to check; execution deferred to repo standards and CI';
    }
  }
  result.checks.push(verifyCheck);

  // ---- 2. processes ----
  const scanFn = opts.scan || ((o) => proc.scan(o));
  const scanned = scanFn({ worktree: loaded.root, ports: config.ports });
  const procCheck = { name: 'proc', status: 'pass', items: [], detail: '' };
  const listenerPids = new Set(scanned.listeners.map((l) => l.pid));
  result.scan = scanned;
  // The command may reference the physical root (/private/tmp/...) or the
  // logical cwd ZCode was launched from (/tmp/...); accept every spelling.
  const variants = rootVariants(loaded.root, opts.cwd);
  const referencesWorktree = (cmd) =>
    typeof cmd === 'string' && variants.some((r) => cmd.includes(r));

  let blocking = 0;
  for (const l of scanned.listeners) {
    if (l.pid === null) {
      // Listener we cannot attribute (another user's process, or restricted
      // /proc): visible, but not provably ours, so it does not block.
      procCheck.items.push(`note: port ${l.port} LISTEN pid unknown :: ${l.command}`);
    } else {
      procCheck.items.push(`port ${l.port} LISTEN pid ${l.pid} :: ${l.command}`);
      blocking++;
    }
  }
  for (const p of scanned.processes) {
    if (listenerPids.has(p.pid) || referencesWorktree(p.command)) {
      procCheck.items.push(`pid ${p.pid} cwd ${p.cwd} :: ${p.command}`);
      blocking++;
    } else {
      // In the worktree but neither listening nor started from worktree
      // files: host infrastructure that inherited the session cwd.
      procCheck.items.push(`note: pid ${p.pid} cwd ${p.cwd} :: ${p.command}`);
    }
  }
  if (blocking) {
    procCheck.status = 'fail';
    procCheck.detail = `${blocking} stray process(es) or configured listener(s); run zdrift clean`;
  } else {
    procCheck.detail = `no stray processes or configured listeners (${scanned.processes.length} in-worktree note(s))`;
  }
  result.checks.push(procCheck);

  // ---- 3. scope ----
  const allowed = opts.paths ? opts.paths.split(',').map((s) => s.trim()).filter(Boolean) : config.allowed_paths;
  const forbidden = config.forbidden_paths;
  const scopeCheck = { name: 'scope', status: 'pass', items: [], detail: '' };
  for (const f of changedFiles) {
    if (forbidden.length && matchAny(forbidden, f)) {
      scopeCheck.items.push(`forbidden path: ${f}`);
    } else if (allowed.length && !matchAny(allowed, f)) {
      scopeCheck.items.push(`outside allowed paths: ${f}`);
    }
  }
  const boundary = reportMod.boundaryTestReason(report);
  for (const f of deletedFiles) {
    if (matchAny(TEST_FILE_PATTERNS, f)) {
      if (boundary) {
        scopeCheck.items.push(`deleted test file: ${f} (boundary_test accepted: ${boundary})`);
      } else {
        scopeCheck.items.push(`deleted test file: ${f} (no boundary_test note in the report)`);
      }
    }
  }
  const hasHard =
    changedFiles.some(
      (f) =>
        (forbidden.length && matchAny(forbidden, f)) ||
        (allowed.length && !matchAny(allowed, f))
    ) || (deletedFiles.some((f) => matchAny(TEST_FILE_PATTERNS, f)) && !boundary);
  scopeCheck.status = hasHard ? 'fail' : 'pass';
  scopeCheck.detail = `${changedFiles.length} changed file(s), ${deletedFiles.length} deleted`;
  result.checks.push(scopeCheck);

  // ---- 4. report ----
  const reportCheck = { name: 'report', status: 'pass', items: [], detail: '' };
  if (!read.ok) {
    reportCheck.status = 'fail';
    reportCheck.items.push(...read.errors);
  } else {
    const subagentsUsed = (opts.ledger || []).some((e) => e.tool === 'Agent');
    const v = reportMod.validate(report, {
      head: facts.head,
      session: opts.session || null,
      changedFiles,
      subagentsUsed,
      docsOnly,
      wavePresent: Boolean(waveBundle),
    });
    reportCheck.items.push(...v.errors);
  }
  if (reportCheck.items.length) reportCheck.status = 'fail';
  reportCheck.detail = read.ok ? `${reportRel} present, head ${facts.head || '?'}` : reportFile;
  result.checks.push(reportCheck);

  // ---- 5. wave ----
  // Reconciliation of the distributed work: every order done with evidence
  // or declared open with a reason, every dispatch mapped to the order (and
  // hash) it was handed. False accounting blocks at every stop; outstanding
  // completeness blocks only when the wave claims complete.
  const waveCheck = { name: 'wave', status: 'pass', items: [], detail: '' };
  if (!waveBundle) {
    waveCheck.status = 'skip';
    waveCheck.detail = 'no wave manifest (plan-less repository)';
  } else {
    const rec = orderMod.reconcile({
      root: loaded.root,
      config,
      waveBundle,
      ledger: opts.ledger,
      report,
      factsFor: (base) => gitFacts(loaded.root, base),
    });
    result.reconciliation = rec;
    for (const f of rec.invariant) waveCheck.items.push(f);
    const complete = waveBundle.wave.status === 'complete';
    for (const c of rec.completeness) {
      if (complete) waveCheck.items.push(c);
      else waveCheck.items.push(`note: ${c} (wave in progress)`);
    }
    for (const n of rec.notes) waveCheck.items.push(`note: ${n}`);
    if (rec.invariant.length || (complete && rec.completeness.length)) {
      waveCheck.status = 'fail';
      waveCheck.detail = `${waveBundle.wave.wave || 'wave'} ${complete ? 'claims complete' : 'in progress'}: ${rec.invariant.length} accounting failure(s)${complete ? `, ${rec.completeness.length} unaccounted` : ''}`;
    } else {
      waveCheck.detail = `${waveBundle.wave.wave || 'wave'} ${complete ? 'complete and accounted' : 'in progress'}: ${rec.notes.length} note(s)`;
    }
  }
  result.checks.push(waveCheck);

  result.status = result.checks.some((c) => c.status === 'fail') ? 'drift' : 'clean';
  return result;
}

function format(result) {
  const lines = [];
  const failed = result.checks.filter((c) => c.status === 'fail').length;
  lines.push(
    `zdrift: ${result.status === 'clean' ? 'all checks passed' : result.status === 'unarmed' ? 'not armed (no checks run)' : `${failed} of ${result.checks.length} checks failed`}`
  );
  lines.push('');
  for (const c of result.checks) {
    lines.push(`${c.name.padEnd(7)} ${c.status.toUpperCase().padEnd(4)} ${c.detail}`);
    for (const item of c.items) lines.push(`         ${item}`);
  }
  return lines.join('\n');
}

module.exports = { runChecks, format, gitFacts, ledgerBacksClaim, rootVariants };
