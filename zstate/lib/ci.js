'use strict';

// CI status for the most relevant PR, via gh only. No other CI integration
// in v0.1.
//
// The runner is injectable: opts.exec(file, args) returns stdout as a string
// and throws on failure. Any failure (gh missing, unauthenticated, network
// down, timeout, no PR) degrades to null. Nothing is ever fabricated.

const { execFileSync } = require('node:child_process');
const { parseRemoteSlug } = require('./vcs');

const EXEC_TIMEOUT_MS = 15000;

function makeRunner(opts = {}) {
  return (
    opts.exec ||
    ((file, args) =>
      execFileSync(file, args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: EXEC_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
      }))
  );
}

// Classify one rollup entry. gh mixes two shapes:
//   StatusContext: { status: EXPECTED | ERROR | FAILURE | PENDING | SUCCESS }
//   CheckRun:      { status: QUEUED | IN_PROGRESS | COMPLETED, conclusion: ... }
// -> 'pass' | 'fail' | 'pending' | 'other'
function classifyCheck(entry) {
  const state = String(entry && entry.state ? entry.state : '').toUpperCase();
  if (state) {
    if (state === 'SUCCESS') return 'pass';
    if (state === 'FAILURE' || state === 'ERROR') return 'fail';
    if (state === 'PENDING' || state === 'EXPECTED') return 'pending';
    return 'other';
  }
  const status = String(entry && entry.status ? entry.status : '').toUpperCase();
  const conclusion = String(entry && entry.conclusion ? entry.conclusion : '').toUpperCase();
  if (status === 'QUEUED' || status === 'IN_PROGRESS') return 'pending';
  if (status === 'COMPLETED' || !status) {
    if (conclusion === 'SUCCESS') return 'pass';
    if (conclusion === 'FAILURE' || conclusion === 'TIMED_OUT' || conclusion === 'STARTUP_FAILURE' || conclusion === 'CANCELLED') return 'fail';
    if (conclusion === 'SKIPPED' || conclusion === 'NEUTRAL') return 'other';
  }
  return status ? 'pending' : 'other';
}

function checkLabel(entry) {
  const name = entry && (entry.name || entry.context);
  return name ? String(name) : '(check)';
}

// gatherCi(cwd, prs, opts) -> { summary, detail } | null
//   summary: "#7: 3 pass, 1 fail, 0 pending"   (manifest prints `ci ` + summary)
//   detail:  short per-check listing for humans/agents (used by `zstate show ci`)
// prs is the array from gatherVcs (or null). The most relevant PR is the one
// whose headRefName is the current branch, else the first open one, else the
// first of the list.
function gatherCi(cwd, prs, opts = {}) {
  const exec = makeRunner(opts);
  try {
    if (!Array.isArray(prs) || !prs.length) return null;

    let branch = null;
    let slug = null;
    try {
      branch = exec('git', ['-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD']).trim();
    } catch {
      branch = null;
    }
    try {
      slug = parseRemoteSlug(exec('git', ['-C', cwd, 'remote', 'get-url', 'origin']).trim());
    } catch {
      slug = null;
    }
    if (!slug) return null;

    const pr =
      (branch && prs.find((p) => p.headRefName === branch)) ||
      prs.find((p) => p.state === 'OPEN') ||
      prs[0];
    if (!pr || pr.number == null) return null;

    const out = exec('gh', ['pr', 'view', String(pr.number), '--json', 'statusCheckRollup', '--repo', slug]);
    const parsed = JSON.parse(out);
    const rollup = parsed && Array.isArray(parsed.statusCheckRollup) ? parsed.statusCheckRollup : null;
    if (!rollup) return null;

    const counts = { pass: 0, fail: 0, pending: 0, other: 0 };
    const fails = [];
    for (const entry of rollup) {
      const kind = classifyCheck(entry);
      counts[kind] += 1;
      if (kind === 'fail') fails.push(checkLabel(entry));
    }

    const summary = `#${pr.number}: ${counts.pass} pass, ${counts.fail} fail, ${counts.pending} pending`;
    let detail = `${summary}${counts.other ? `, ${counts.other} other` : ''} (${rollup.length} checks)`;
    if (fails.length) detail += `\n  failing: ${fails.slice(0, 8).join(', ')}${fails.length > 8 ? `, +${fails.length - 8} more` : ''}`;

    return { summary, detail };
  } catch {
    return null;
  }
}

module.exports = {
  gatherCi,
  classifyCheck,
};
