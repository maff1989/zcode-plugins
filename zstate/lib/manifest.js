'use strict';

// Manifest and PreToolUse slice composition.
//
// buildManifest: plain text, at most 20 lines, anomalies first. Sections the
// gather could not produce are omitted entirely; nothing is ever fabricated.
//
// buildPreToolSlice: 1-6 lines injected ahead of a mutation command, or null
// when the command matches nothing and there is no instruction drift (the
// hook then emits nothing).

const procmini = require('./procmini');
const { gatherVcs, gitRoot } = require('./vcs');
const { gatherCi } = require('./ci');
const instruct = require('./instruct');

const MAX_MANIFEST_LINES = 20;
const MAX_SVC_ENTRIES = 3;
const MAX_INSTR_FILES = 8;
const MAX_CMD_CHARS = 80;

// Mutation-command matcher. Each pattern matches at a command segment
// boundary: start of string, after `&&`, `||`, `;`, `|`, or `&`, optionally
// with leading args like `cd x &&`. Single-word patterns need a word
// boundary so `gitlog` never matches `git`.
const MUTATION_PATTERNS = {
  git: ['git push', 'git merge', 'git checkout', 'git rebase', 'git reset'],
  gh: ['gh pr create', 'gh pr merge', 'gh pr edit', 'gh pr close'],
  test: ['npm test', 'npm run test', 'pnpm test', 'pnpm run test', 'make test', 'pytest', 'vitest', 'jest'],
};

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function patternRe(pattern) {
  const body = pattern.split(/\s+/).map(escapeRe).join('\\s+');
  return new RegExp(`(?:^|&&|\\|\\||[;|&])\\s*${body}\\b`);
}

const COMPILED = Object.entries(MUTATION_PATTERNS).map(([family, patterns]) => ({
  family,
  patterns: patterns.map((p) => ({ pattern: p, re: patternRe(p) })),
}));

// matchFamilies(command) -> { git: bool, gh: bool, test: bool, matched: [patterns] }
// null-ish when nothing matched.
function matchFamilies(command) {
  if (typeof command !== 'string' || !command.trim()) return null;
  const out = { git: false, gh: false, test: false, matched: [] };
  for (const { family, patterns } of COMPILED) {
    for (const { pattern, re } of patterns) {
      if (re.test(command)) {
        out[family] = true;
        out.matched.push(pattern);
      }
    }
  }
  return out.git || out.gh || out.test ? out : null;
}

function shorten(command) {
  const c = String(command).replace(/\s+/g, ' ').trim();
  return c.length > MAX_CMD_CHARS ? `${c.slice(0, MAX_CMD_CHARS - 3)}...` : c;
}

function formatEntry(entry) {
  const port = entry.port != null ? ` (port ${entry.port})` : '';
  return `pid ${entry.pid} ${shorten(entry.command)}${port}`;
}

// Worktree activity, deduplicated by pid (a process that both runs and
// listens is shown once, in listener form with its port, keeping the fuller
// command line the process scan resolved). Listeners first.
function worktreeEntries(scan) {
  const processByPid = new Map(scan.processes.map((p) => [p.pid, p]));
  const seen = new Set();
  const entries = [];
  for (const l of scan.listeners) {
    if (seen.has(l.pid)) continue;
    seen.add(l.pid);
    const proc = processByPid.get(l.pid);
    entries.push(proc ? { ...l, command: proc.command || l.command } : l);
  }
  for (const p of scan.processes) {
    if (seen.has(p.pid)) continue;
    seen.add(p.pid);
    entries.push(p);
  }
  return { entries: entries.slice(0, MAX_SVC_ENTRIES), total: scan.listeners.length + scan.processes.length };
}

// PR ordering: the current branch's PR first, then open PRs, then the rest.
function orderPrs(vcs) {
  const prs = Array.isArray(vcs.prs) ? vcs.prs : [];
  const branchPr = prs.find((p) => p.headRefName === vcs.branch);
  const rest = prs.filter((p) => p !== branchPr);
  const open = rest.filter((p) => p.state === 'OPEN');
  const others = rest.filter((p) => p.state !== 'OPEN');
  return [...(branchPr ? [branchPr] : []), ...open, ...others];
}

function vcsCounts(vcs) {
  if (!vcs) return '';
  if (vcs.upstream && vcs.ahead != null && vcs.behind != null) {
    return ` (ahead ${vcs.ahead}, behind ${vcs.behind} of ${vcs.upstream})`;
  }
  return '';
}

const ANOMALY_ORDER = { ci: 1, instr: 2, behind: 3 };

// Reorder so anomalies come first (ci failure, instruction drift, branch
// behind), then apply the hard line cap.
function composeManifest(header, sections) {
  const anomalies = sections
    .filter((s) => s.anomaly)
    .sort((a, b) => (ANOMALY_ORDER[a.anomaly] || 99) - (ANOMALY_ORDER[b.anomaly] || 99));
  const rest = sections.filter((s) => !s.anomaly);
  const lines = [header, ...anomalies, ...rest].map((s) => s.text).filter(Boolean);
  return lines.slice(0, MAX_MANIFEST_LINES).join('\n');
}

// Compare a fresh snapshot against the stored baseline for this session.
// save=true (SessionStart) also persists the fresh snapshot as the new
// baseline; save=false (PreToolUse) only compares, so the baseline stays the
// session-start one and "since session start" stays accurate. When there is
// no stored baseline there is nothing to compare, so callers omit the
// section (never claim "unchanged" without a comparison).
function instructDrift(root, sessionId, dataDir, exec, { save = false } = {}) {
  const newMap = instruct.snapshotInstruct(root, { exec });
  const oldMap = dataDir && sessionId ? instruct.load(dataDir, sessionId) : null;
  if (save && dataDir && sessionId) instruct.persist(dataDir, sessionId, newMap);
  if (!oldMap) return { hasBaseline: false, changed: [] };
  return { hasBaseline: true, changed: instruct.changedFiles(oldMap, newMap) };
}

function formatChangedFiles(changed) {
  const shown = changed.slice(0, MAX_INSTR_FILES);
  const extra = changed.length - shown.length;
  return `${shown.join(', ')}${extra > 0 ? `, +${extra} more` : ''}`;
}

// buildManifest({ cwd, sessionId, dataDir, exec, now }) -> plain text.
// Always at least the header line, so the SessionStart hook always has
// something to inject.
function buildManifest(opts = {}) {
  const cwd = opts.cwd || process.cwd();
  const { sessionId, dataDir, exec } = opts;
  const ts = (opts.now ? new Date(opts.now) : new Date()).toISOString();
  const header = { text: `zstate ${ts}` };
  const sections = [];

  const root = gitRoot(cwd, { exec }) || cwd;

  let vcs = null;
  try {
    vcs = gatherVcs(cwd, { exec });
  } catch {
    vcs = null;
  }

  if (vcs) {
    const repoTok = vcs.repoSlug ? `repo ${vcs.repoSlug}` : null;
    const branchTok = `branch ${vcs.branch}${vcsCounts(vcs)}`;
    sections.push({ text: [repoTok, branchTok].filter(Boolean).join(' ') });
    if (vcs.upstream && vcs.behind > 0) {
      sections.push({ text: `! branch ${vcs.branch} is ${vcs.behind} behind ${vcs.upstream}`, anomaly: 'behind' });
    }

    const prs = orderPrs(vcs).slice(0, 3);
    if (prs.length) {
      const entries = prs.map((p) => `#${p.number} ${p.state} ${p.title}`);
      sections.push({ text: `prs ${entries.join(' | ')}` });
    }
  }

  let ci = null;
  try {
    ci = vcs ? gatherCi(cwd, vcs.prs, { exec }) : null;
  } catch {
    ci = null;
  }
  if (ci) {
    const failing = /\b([1-9]\d*) fail\b/.test(ci.summary);
    sections.push({ text: `ci ${ci.summary}`, anomaly: failing ? 'ci' : null });
  }

  let svc = null;
  try {
    svc = procmini.scan({ worktree: root, exec });
  } catch {
    svc = null;
  }
  if (svc) {
    const { entries, total } = worktreeEntries(svc);
    if (entries.length) {
      sections.push({ text: `svc ${total} process(es)/listener(s) from this worktree: ${formatEntry(entries[0])}` });
      for (const e of entries.slice(1)) sections.push({ text: `svc ${formatEntry(e)}` });
    }
  }

  try {
    const drift = instructDrift(root, sessionId, dataDir, exec, { save: true });
    if (drift.hasBaseline) {
      if (drift.changed.length) {
        sections.push({ text: `instr CHANGED: ${formatChangedFiles(drift.changed)}`, anomaly: 'instr' });
      } else {
        sections.push({ text: 'instr unchanged since session start' });
      }
    }
  } catch {
    // instruct unavailable; omit the section
  }

  return composeManifest(header, sections);
}

// buildPreToolSlice({ cwd, sessionId, dataDir, command, exec }) -> text | null.
// Instruction drift is checked on every mutation command, whatever family
// matched; when nothing matched and there is no drift, returns null.
function buildPreToolSlice(opts = {}) {
  const cwd = opts.cwd || process.cwd();
  const { sessionId, dataDir, exec } = opts;
  const command = opts.command;

  const fam = matchFamilies(command);
  const root = gitRoot(cwd, { exec }) || cwd;
  const lines = [];

  if (fam && (fam.git || fam.gh)) {
    try {
      const vcs = gatherVcs(cwd, { exec });
      if (vcs) {
        lines.push(`branch ${vcs.branch}${vcsCounts(vcs)}`);
        if (Array.isArray(vcs.prs)) {
          const pr = vcs.prs.find((p) => p.headRefName === vcs.branch);
          if (pr && pr.number != null) lines.push(`pr #${pr.number} ${pr.state}`);
        }
      }
    } catch {
      // vcs unavailable; omit its lines
    }
  }

  if (fam && fam.test) {
    try {
      const { entries } = worktreeEntries(procmini.scan({ worktree: root, exec }));
      for (const e of entries) lines.push(`svc ${formatEntry(e)}`);
    } catch {
      // service unavailable; omit the guard
    }
  }

  try {
    const drift = instructDrift(root, sessionId, dataDir, exec);
    if (drift.hasBaseline && drift.changed.length) {
      lines.unshift(`instr CHANGED since session start: ${formatChangedFiles(drift.changed)} (re-read them)`);
    }
  } catch {
    // drift check unavailable; never block the command on it
  }

  return lines.length ? lines.join('\n') : null;
}

module.exports = {
  buildManifest,
  buildPreToolSlice,
  matchFamilies,
  composeManifest,
  MUTATION_PATTERNS,
};
