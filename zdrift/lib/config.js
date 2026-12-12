'use strict';

// Repo configuration loader.
//
// zdrift arms itself for a repository when either
//   - .zcode/drift.json is present (explicit opt-in), or
//   - the repository has a package.json (defaults mode).
// Anything else (no drift.json, no package.json, or not a git repository)
// leaves the session unarmed and the Stop hook passes silently.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const DEFAULTS = {
  verify: null,
  fast: null,
  base: null,
  allowed_paths: [],
  forbidden_paths: [],
  ports: [],
  artifacts: [],
  report: 'drift-report.json',
  timeout_seconds: 600,
  verify_at_stop: false,
  wave: '.zcode/drift/wave.json',
};

const KNOWN_KEYS = Object.keys(DEFAULTS);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function isGitRepo(dir, git) {
  try {
    git(dir, ['rev-parse', '--show-toplevel']);
    return true;
  } catch {
    return false;
  }
}

function resolveBase(dir, configured, git) {
  if (configured) return configured;
  for (const ref of ['origin/main', 'main']) {
    try {
      git(dir, ['rev-parse', '--verify', '--quiet', ref]);
      return ref;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

// load(dir) -> { dir, gitRoot, armed, mode, config }
//   mode is 'config' (drift.json), 'defaults' (package.json), or 'unarmed'.
function load(dir, opts = {}) {
  const git = opts.git || ((cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));

  const gitRoot = (() => {
    try {
      return git(dir, ['rev-parse', '--show-toplevel']).trim();
    } catch {
      return null;
    }
  })();

  const root = gitRoot || dir;
  const driftPath = path.join(root, '.zcode', 'drift.json');
  const pkgPath = path.join(root, 'package.json');

  const drift = readJson(driftPath);
  const pkg = readJson(pkgPath);

  let mode = 'unarmed';
  if (fs.existsSync(driftPath)) mode = 'config'; // present even when unparseable
  else if (pkg) mode = 'defaults';

  const armed = mode !== 'unarmed' && isGitRepo(root, git);

  const config = Object.assign({}, DEFAULTS);
  if (drift) {
    for (const key of KNOWN_KEYS) {
      if (drift[key] !== undefined) config[key] = drift[key];
    }
  }
  // Empty or non-string commands mean "not configured", same as null.
  for (const key of ['verify', 'fast']) {
    if (config[key] !== null && typeof config[key] !== 'string') config[key] = null;
    if (typeof config[key] === 'string' && !config[key].trim()) config[key] = null;
  }
  if (config.verify === undefined || config.verify === null) {
    if (mode === 'defaults' && pkg && pkg.scripts && typeof pkg.scripts.verify === 'string') {
      config.verify = 'npm run verify';
    }
  }
  if (config.base === null) {
    config.base = resolveBase(root, null, git);
  } else {
    config.base = resolveBase(root, config.base, git);
  }

  return {
    dir,
    root,
    gitRoot,
    armed,
    mode,
    config,
    verifyMissing: armed && config.verify === null && mode === 'defaults',
  };
}

module.exports = { load, DEFAULTS };
