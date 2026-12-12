'use strict';

// Git and GitHub state for one working directory.
//
// All external calls go through an injectable runner: opts.exec(file, args)
// returns stdout as a string and throws on failure (non-zero exit, timeout).
// Every failure degrades: a missing source means null for that field or null
// for the whole gather, never a thrown error and never a fabricated value.

const { execFileSync } = require('node:child_process');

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

// Parse an owner/name slug from a git remote URL.
// Handles: https://github.com/owner/name.git, git@github.com:owner/name.git,
// ssh://git@github.com/owner/name.git. Returns null for anything else.
function parseRemoteSlug(url) {
  if (typeof url !== 'string') return null;
  let m = url.match(/^https?:\/\/[^/]+\/(.+)$/i);
  if (!m) m = url.match(/^ssh:\/\/[^/]+\/(.+)$/i);
  if (!m) m = url.match(/^[^@]+@[^:]+:(.+)$/);
  if (!m) return null;
  const tail = m[1].replace(/\.git\/?$/i, '').replace(/\/+$/, '');
  const parts = tail.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
}

function git(cwd, args, exec) {
  return exec('git', ['-C', cwd, ...args]).trim();
}

// The git worktree root, or null outside a git repo.
function gitRoot(cwd, opts = {}) {
  const exec = makeRunner(opts);
  try {
    return git(cwd, ['rev-parse', '--show-toplevel'], exec);
  } catch {
    return null;
  }
}

// gatherVcs(cwd, opts) ->
//   { branch, upstream, ahead, behind, repoSlug,
//     prs: [{ number, title, state, headRefName }] | null }
// Returns null overall outside a git repo. ahead/behind are null without an
// upstream; prs is null when gh is missing, unauthenticated, slow, or failed.
function gatherVcs(cwd, opts = {}) {
  const exec = makeRunner(opts);
  let branch;
  try {
    branch = git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'], exec);
    if (!branch) return null;
  } catch {
    return null;
  }

  const vcs = { branch, upstream: null, ahead: null, behind: null, repoSlug: null, prs: null };

  try {
    vcs.upstream = git(cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], exec);
  } catch {
    vcs.upstream = null; // no upstream configured or upstream ref missing
  }

  if (vcs.upstream) {
    try {
      const counts = git(cwd, ['rev-list', '--left-right', '--count', `${vcs.upstream}...HEAD`], exec);
      const [left, right] = counts.split(/\s+/).map(Number);
      if (Number.isFinite(left) && Number.isFinite(right)) {
        vcs.behind = left; // commits only on the upstream side
        vcs.ahead = right; // commits only on HEAD's side
      }
    } catch {
      vcs.ahead = null;
      vcs.behind = null;
    }
  }

  try {
    vcs.repoSlug = parseRemoteSlug(git(cwd, ['remote', 'get-url', 'origin'], exec));
  } catch {
    vcs.repoSlug = null;
  }

  if (vcs.repoSlug) {
    try {
      const out = exec('gh', [
        'pr',
        'list',
        '--state',
        'all',
        '--limit',
        '8',
        '--json',
        'number,title,state,headRefName',
        '--repo',
        vcs.repoSlug,
      ]);
      const parsed = JSON.parse(out);
      if (Array.isArray(parsed)) {
        vcs.prs = parsed.map((p) => ({
          number: Number(p.number),
          title: String(p.title ?? ''),
          state: String(p.state ?? ''),
          headRefName: p.headRefName == null ? null : String(p.headRefName),
        }));
      }
    } catch {
      vcs.prs = null; // gh missing, unauthenticated, network down, timeout
    }
  }

  return vcs;
}

module.exports = {
  gatherVcs,
  gitRoot,
  parseRemoteSlug,
};
