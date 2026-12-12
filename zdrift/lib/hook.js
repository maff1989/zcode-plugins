'use strict';

// Hook event dispatch.
//
// SessionStart -> sessions/<sid>/session.json
// PostToolUse  -> sessions/<sid>/ledger.jsonl
// Stop         -> sessions/<sid>/attest.json + exit 0 (pass) or 2 (block)
//
// ZCode caps Stop continuations at three; the hook keeps its own count and
// writes status "unresolved" once the budget is spent so the stop goes
// through and the parent can see it.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const cfg = require('./config');
const checkMod = require('./check');
const orderMod = require('./order');

const MAX_BLOCKS = 3;

function home() {
  return process.env.ZDRIFT_HOME || path.join(os.homedir(), '.zcode', 'drift');
}

function sessionDir(sessionId) {
  return path.join(home(), 'sessions', sessionId);
}

function readStdin() {
  return new Promise((resolve) => {
    let raw = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (raw += c));
    process.stdin.on('end', () => resolve(raw));
    process.stdin.on('error', () => resolve(raw));
  });
}

function parseInput(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function sha(input) {
  return crypto.createHash('sha256').update(JSON.stringify(input ?? null)).digest('hex').slice(0, 16);
}

// Most recent session directory, optionally restricted to a repository so a
// CLI run in one repo never reads another repo's ledger.
function latestSessionDir(rootFilter) {
  const sessionsRoot = path.join(home(), 'sessions');
  let entries = [];
  try {
    entries = fs.readdirSync(sessionsRoot).filter((n) => n.startsWith('sess_'));
  } catch {
    return null;
  }
  let best = null;
  let bestMtime = 0;
  for (const name of entries) {
    const dir = path.join(sessionsRoot, name);
    if (rootFilter) {
      try {
        const s = JSON.parse(fs.readFileSync(path.join(dir, 'session.json'), 'utf8'));
        if (s.git_root && s.git_root !== rootFilter) continue;
      } catch {
        continue; // unreadable session: not a safe fallback
      }
    }
    const stat = fs.statSync(dir);
    if (stat.mtimeMs > bestMtime) {
      bestMtime = stat.mtimeMs;
      best = dir;
    }
  }
  return best;
}

function loadLedger(sessionId, opts = {}) {
  let file = null;
  if (sessionId) {
    file = path.join(sessionDir(sessionId), 'ledger.jsonl');
  } else {
    // CLI use without a session env: fall back to the most recent session
    // in the same repository.
    const dir = latestSessionDir(opts.root || null);
    if (dir) file = path.join(dir, 'ledger.jsonl');
  }
  if (!file) return [];
  let raw = '';
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  return raw
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

// Tool aliases: Task -> Agent, ApplyPatch -> Edit.
function normalizeTool(name) {
  if (name === 'Task') return 'Agent';
  if (name === 'ApplyPatch') return 'Edit';
  return name;
}

function ledgerEntry(input) {
  const tool = normalizeTool(input.tool_name || input.toolName);
  const ti = input.tool_input || input.toolInput || {};
  const tr = input.tool_response || input.toolResponse || {};
  const entry = {
    ts: input.timestamp || new Date().toISOString(),
    tool,
    tool_use_id: input.tool_use_id || input.toolCallId || null,
    input_sha256: sha(ti),
  };
  if (tool === 'Bash') {
    entry.command = String(ti.command || '').slice(0, 2000);
    entry.exit_code = typeof tr.exitCode === 'number' ? tr.exitCode : null;
    entry.timed_out = Boolean(tr.timedOut);
    entry.truncated = Boolean(tr.stdoutTruncated || tr.stderrTruncated);
    entry.output_bytes = tr.stdoutBytes ?? null;
  } else if (tool === 'Edit' || tool === 'Write' || tool === 'Read') {
    entry.file_path = ti.file_path || null;
    if (tool === 'Edit') entry.old_string_len = ti.old_string ? String(ti.old_string).length : null;
  } else if (tool === 'Agent') {
    entry.agent_id = tr.agentId || null;
    entry.title = ti.description || tr.description || null;
    entry.child_session = tr.childSessionId || null;
    entry.output_file = tr.outputFile || null;
    // Order tags the parent embedded in the dispatch prompt, for the
    // dispatch-to-order reconciliation at Stop.
    entry.order_tags = orderMod.orderTags(ti.prompt || tr.prompt || '');
  }
  return entry;
}

function handleSessionStart(input) {
  const sid = input.session_id || input.sessionId;
  if (!sid) return 0;
  const loaded = cfg.load(input.cwd || process.cwd());
  const dir = sessionDir(sid);
  fs.mkdirSync(dir, { recursive: true });
  let head = null;
  try {
    head = require('node:child_process')
      .execFileSync('git', ['rev-parse', 'HEAD'], { cwd: loaded.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .trim();
  } catch {
    head = null;
  }
  fs.writeFileSync(
    path.join(dir, 'session.json'),
    JSON.stringify(
      {
        session_id: sid,
        cwd: input.cwd,
        git_root: loaded.gitRoot,
        head,
        started_at: input.timestamp || new Date().toISOString(),
        source: input.source || null,
        mode: loaded.mode,
        armed: loaded.armed,
        config: loaded.config,
      },
      null,
      2
    )
  );
  return 0;
}

function handlePostToolUse(input) {
  const sid = input.session_id || input.sessionId;
  if (!sid) return 0;
  const dir = sessionDir(sid);
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, 'ledger.jsonl'), JSON.stringify(ledgerEntry(input)) + '\n');
  return 0;
}

function handleStop(input, flags) {
  const sid = input.session_id || input.sessionId;
  const cwd = input.cwd || process.cwd();
  // Only attest into this session's own directory; never guess another one.
  const dir = sid ? sessionDir(sid) : null;
  const ledger = loadLedger(sid);

  const result = checkMod.runChecks({ cwd, session: sid, ledger, paths: flags.paths });

  const attestPath = dir ? path.join(dir, 'attest.json') : null;
  let blockCount = 0;
  if (attestPath) {
    try {
      blockCount = JSON.parse(fs.readFileSync(attestPath, 'utf8')).block_count || 0;
    } catch {
      blockCount = 0;
    }
  }

  const stopHookActive = Boolean(input.stop_hook_active ?? input.stopHookActive);
  const budgetSpent = stopHookActive && blockCount >= MAX_BLOCKS;

  let status = result.status;
  if (result.status === 'drift' && budgetSpent) status = 'unresolved';
  if (result.status === 'drift' && !budgetSpent) blockCount += 1;

  if (attestPath) {
    fs.mkdirSync(path.dirname(attestPath), { recursive: true });
    fs.writeFileSync(
      attestPath,
      JSON.stringify(
        {
          status,
          head: result.head,
          block_count: blockCount,
          checked_at: new Date().toISOString(),
          checks: result.checks,
          verify: result.verify,
          wave: result.wave || null,
        },
        null,
        2
      )
    );
  }

  if (result.status === 'unarmed') {
    return 0; // not a zdrift repo: pass silently
  }
  if (result.status === 'clean') {
    process.stderr.write(`zdrift: clean (attestation ${attestPath})\n`);
    return 0;
  }
  if (budgetSpent) {
    process.stderr.write(
      `zdrift: unresolved after ${MAX_BLOCKS} blocks; allowing the stop. Attestation: ${attestPath}\n` +
        'The parent must review the failures and the diff before trusting this session.\n'
    );
    return 0;
  }
  process.stderr.write(checkMod.format(result) + '\n');
  const bin = path.join(path.dirname(__dirname), 'bin', 'zdrift');
  // Some hosts materialize the plugin cache without the execute bit; always
  // show an invocation that works.
  let run = bin;
  try {
    fs.accessSync(bin, fs.constants.X_OK);
  } catch {
    run = `node ${bin}`;
  }
  process.stderr.write(
    `\nFix the failures, run ${run} check --block, then stop again.\n` +
      (attestPath ? `Attestation: ${attestPath}\n` : '') +
      `Run ${run} explain for details.\n`
  );
  return flags.block ? 2 : 0;
}

async function main(argv) {
  const event = argv[0];
  const flags = { block: argv.includes('--block'), paths: null };
  const pathsIdx = argv.indexOf('--paths');
  if (pathsIdx !== -1 && argv[pathsIdx + 1]) flags.paths = argv[pathsIdx + 1];

  const raw = await readStdin();
  if (process.env.ZDRIFT_DEBUG) {
    const dir = path.join(home(), 'debug');
    fs.mkdirSync(dir, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    fs.writeFileSync(path.join(dir, `${event}-${ts}-${process.pid}.json`), raw || '(empty stdin)');
  }
  const input = parseInput(raw);

  switch (event) {
    case 'SessionStart':
      return handleSessionStart(input);
    case 'PostToolUse':
      return handlePostToolUse(input);
    case 'Stop':
      return handleStop(input, flags);
    default:
      process.stderr.write(`zdrift hook: unknown event ${event}\n`);
      return 0;
  }
}

module.exports = { main, ledgerEntry, normalizeTool, home, sessionDir, loadLedger };
