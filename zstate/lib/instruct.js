'use strict';

// Instruction-file drift tracking: hash AGENTS.md at the git root plus every
// SKILL.md under .zcode/skills/ or skills/, remember the set per session, and
// report what changed since the baseline was stored.
//
// Storage layout: <dir>/sessions/<sessionId>/instruct.json
// On persist, session dirs are pruned to the 20 most recent by mtime.

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gitRoot } = require('./vcs');

const SKILL_CAP = 20; // cap on SKILL.md files per snapshot
const KEEP_SESSIONS = 20; // session dirs kept on disk

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function toPosix(p) {
  return p.split(path.sep).join('/');
}

// The root whose instruction files are tracked: the git worktree root when
// available, else cwd itself (so non-git directories still get guarded).
function resolveRoot(cwd, opts = {}) {
  return gitRoot(cwd, opts) || cwd;
}

function listSkillFiles(skillsDir) {
  const found = [];
  const walk = (dir, rel) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const abs = path.join(dir, entry.name);
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(abs, relPath);
        if (found.length >= SKILL_CAP) return;
      } else if (entry.isFile() && entry.name === 'SKILL.md') {
        found.push(relPath);
        if (found.length >= SKILL_CAP) return;
      }
    }
  };
  walk(skillsDir, '');
  return found.slice(0, SKILL_CAP);
}

// snapshotInstruct(cwd, opts) -> map of relative path -> sha256.
// Empty map when nothing trackable exists. Sorted keys for determinism.
function snapshotInstruct(cwd, opts = {}) {
  const map = {};
  let skillCount = 0;
  try {
    const root = resolveRoot(cwd, opts);

    const agents = path.join(root, 'AGENTS.md');
    try {
      if (fs.statSync(agents).isFile()) map['AGENTS.md'] = sha256(fs.readFileSync(agents, 'utf8'));
    } catch {
      // no AGENTS.md here
    }

    for (const rel of ['.zcode/skills', 'skills']) {
      const dir = path.join(root, ...rel.split('/'));
      let stat = null;
      try {
        stat = fs.statSync(dir);
      } catch {
        stat = null;
      }
      if (!stat || !stat.isDirectory()) continue;
      if (skillCount >= SKILL_CAP) break;
      for (const relPath of listSkillFiles(dir)) {
        if (skillCount >= SKILL_CAP) break;
        try {
          map[`${rel}/${relPath}`] = sha256(fs.readFileSync(path.join(dir, relPath), 'utf8'));
          skillCount += 1;
        } catch {
          // unreadable mid-walk; skip rather than fabricate
        }
      }
    }

    return Object.keys(map)
      .sort()
      .reduce((acc, k) => {
        acc[k] = map[k];
        return acc;
      }, {});
  } catch {
    return {};
  }
}

function sanitizeSessionId(sessionId) {
  return String(sessionId).replace(/[^A-Za-z0-9._-]/g, '_');
}

function sessionFile(dir, sessionId) {
  return path.join(dir, 'sessions', sanitizeSessionId(sessionId), 'instruct.json');
}

// persist(dir, sessionId, map): write the snapshot, prune old sessions.
function persist(dir, sessionId, map) {
  try {
    if (!dir || !sessionId) return false;
    const file = sessionFile(dir, sessionId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      `${JSON.stringify({ version: 1, savedAt: new Date().toISOString(), snapshot: map }, null, 2)}\n`,
    );
    prune(dir);
    return true;
  } catch {
    return false;
  }
}

// Keep only the KEEP_SESSIONS most recent session dirs by mtime.
function prune(dir) {
  try {
    const sessionsDir = path.join(dir, 'sessions');
    const entries = fs
      .readdirSync(sessionsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => {
        let mtimeMs = 0;
        try {
          mtimeMs = fs.statSync(path.join(sessionsDir, e.name)).mtimeMs;
        } catch {
          mtimeMs = 0;
        }
        return { name: e.name, mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const stale of entries.slice(KEEP_SESSIONS)) {
      try {
        fs.rmSync(path.join(sessionsDir, stale.name), { recursive: true, force: true });
      } catch {
        // best effort
      }
    }
  } catch {
    // no sessions dir yet
  }
}

// load(dir, sessionId) -> the stored snapshot map, or null when absent.
function load(dir, sessionId) {
  try {
    if (!dir || !sessionId) return null;
    const raw = fs.readFileSync(sessionFile(dir, sessionId), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.snapshot !== 'object' || parsed.snapshot === null) return null;
    return parsed.snapshot;
  } catch {
    return null;
  }
}

// changedFiles(oldMap, newMap) -> sorted array of paths added, removed, or
// hash-changed. Empty array when identical or when either side is missing.
function changedFiles(oldMap, newMap) {
  if (!oldMap || !newMap) return [];
  const changed = [];
  const keys = new Set([...Object.keys(oldMap), ...Object.keys(newMap)]);
  for (const k of keys) {
    const before = oldMap[k];
    const after = newMap[k];
    if (before === undefined || after === undefined || before !== after) changed.push(k);
  }
  return changed.sort();
}

module.exports = {
  snapshotInstruct,
  persist,
  load,
  prune,
  changedFiles,
  sha256,
};
