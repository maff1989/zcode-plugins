'use strict';

// Work orders and wave reconciliation.
//
// A wave manifest (.zcode/drift/wave.json) lists work orders compiled by the
// parent from the distributed plan (Linear cards today). Each order carries a
// done_when array of machine-checkable clauses. The parent's Stop reconciles:
// every order is done with evidence, or explicitly declared open with a
// reason, and every Agent dispatch maps to the order it was handed.
//
// Drift is accounting, not semantics: the hook proves the books balance, not
// that the done_when captured the card's intent. The parent compiles, and a
// parent that compiles dishonestly is outside this threat model.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { matchAny } = require('./glob');

const ORDER_TAG_RE = /\[zdrift-order:([^\]\s]+):([0-9a-f]{6,16})\]/g;

function hashFile(file) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
  } catch {
    return null;
  }
}

// loadWave(root, config) -> { file, wave, orders: [{file, hash, order}] } or
// null when no wave manifest exists (a plan-less repository).
function loadWave(root, config) {
  const waveFile = path.resolve(root, config.wave || '.zcode/drift/wave.json');
  let wave;
  try {
    wave = JSON.parse(fs.readFileSync(waveFile, 'utf8'));
  } catch {
    return null;
  }
  if (!wave || !Array.isArray(wave.orders)) return null;

  const orders = [];
  for (const rel of wave.orders) {
    const file = path.resolve(root, rel);
    let order = null;
    try {
      order = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      orders.push({ file, hash: null, order: null, rel });
      continue;
    }
    orders.push({ file, hash: hashFile(file), order, rel });
  }
  return { file: waveFile, wave, orders };
}

function validateOrderShape(order) {
  const errors = [];
  if (!order || typeof order !== 'object') return ['order is not an object'];
  if (typeof order.id !== 'string' || !order.id) errors.push('missing field: id');
  if (!Array.isArray(order.done_when) || order.done_when.length === 0) {
    errors.push('missing field: done_when (non-empty array)');
    return errors;
  }
  for (const [i, clause] of order.done_when.entries()) {
    if (!clause || typeof clause !== 'object' || !clause.type) {
      errors.push(`done_when[${i}]: missing type`);
      continue;
    }
    if (clause.type === 'files' && (!Array.isArray(clause.expect) || !clause.expect.length)) {
      errors.push(`done_when[${i}]: files clause needs a non-empty expect array`);
    }
    if (clause.type === 'command' && (typeof clause.cmd !== 'string' || !clause.cmd.trim())) {
      errors.push(`done_when[${i}]: command clause needs cmd`);
    }
    if (clause.type === 'report' && clause.require !== 'subagent_verified') {
      errors.push(`done_when[${i}]: unknown report require "${clause.require}"`);
    }
    if (!['files', 'command', 'report'].includes(clause.type)) {
      errors.push(`done_when[${i}]: unknown type "${clause.type}"`);
    }
  }
  return errors;
}

function orderTags(prompt) {
  const tags = [];
  let m;
  const re = new RegExp(ORDER_TAG_RE.source, 'g');
  while ((m = re.exec(String(prompt || ''))) !== null) tags.push({ id: m[1], hash: m[2] });
  return tags;
}

function normalizeCmd(cmd) {
  return String(cmd).replace(/\s+/g, ' ').trim();
}

// zdrift's own read-only invocations do not count as session activity:
// running `zdrift check` after a verify run must not stale its evidence.
const SELF_RE = /bin\/zdrift(\s|$)|(^|\s)zdrift\s+(check|explain|report|status)/;

function isSelfEvent(e) {
  return e.tool === 'Bash' && SELF_RE.test(String(e.command || ''));
}

// Command evidence: a ledger Bash event whose command contains the claimed
// command, exit 0, untruncated, and FRESH: no tool event of any kind was
// recorded after it, ignoring zdrift's own read-only CLI runs. Head-anchoring
// is useless here because distributed work is typically uncommitted;
// last-event freshness is the property we want.
function commandEvidence(ledger, cmd) {
  const want = normalizeCmd(cmd);
  if (want.length < 2) return { ok: false, fresh: false, reason: `command is too short to check: "${cmd}"` };
  const events = (ledger || [])
    .filter((e) => !isSelfEvent(e))
    .slice()
    .sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')));
  let best = null;
  for (const e of events) {
    if (e.tool !== 'Bash') continue;
    if (normalizeCmd(e.command || '').includes(want)) best = e;
  }
  if (!best) return { ok: false, fresh: false, reason: `no ledger run of "${cmd}"` };
  if (best.exit_code !== 0) {
    return { ok: false, fresh: true, reason: `ledger run of "${cmd}" exited ${best.exit_code}` };
  }
  if (best.truncated) {
    return { ok: false, fresh: true, reason: `ledger run of "${cmd}" has truncated output` };
  }
  const lastTs = events.length ? String(events[events.length - 1].ts || '') : '';
  const fresh = String(best.ts || '') >= lastTs;
  return {
    ok: fresh,
    fresh,
    reason: fresh ? null : `ledger run of "${cmd}" is stale: tool events were recorded after it`,
    entry: best,
  };
}

// evaluateOrder(order, ctx {facts, ledger, report}) -> {ok, clauses: [{clause, ok, detail}]}
// ctx.facts is the gitFacts result for this order's base.
function evaluateOrder(order, ctx) {
  const clauses = [];
  for (const clause of order.done_when || []) {
    if (!clause || !clause.type) {
      clauses.push({ clause, ok: false, detail: 'malformed clause' });
      continue;
    }
    if (clause.type === 'files') {
      const mode = clause.mode === 'all' ? 'all' : 'any';
      const changed = ctx.facts ? ctx.facts.changed : [];
      const hits = (clause.expect || []).map((pat) => changed.filter((f) => matchAny([pat], f)));
      const satisfied =
        mode === 'all'
          ? hits.length > 0 && hits.every((h) => h.length > 0)
          : hits.some((h) => h.length > 0);
      clauses.push({
        clause,
        ok: satisfied,
        detail: satisfied
          ? `files evidence: ${hits.flat().slice(0, 5).join(', ')}`
          : `no diff entry matches ${JSON.stringify(clause.expect)} (mode ${mode}, base ${ctx.base || '(default)'})`,
      });
    } else if (clause.type === 'command') {
      const ev = commandEvidence(ctx.ledger, clause.cmd);
      clauses.push({ clause, ok: ev.ok, detail: ev.ok ? `command evidence: "${clause.cmd}" ran clean and fresh` : ev.reason });
    } else if (clause.type === 'report') {
      const entry = (ctx.report && Array.isArray(ctx.report.subagents) ? ctx.report.subagents : []).find(
        (s) => s && s.order === order.id && s.verified_by
      );
      clauses.push({
        clause,
        ok: Boolean(entry),
        detail: entry
          ? `report countersign: ${order.id} verified_by ${entry.verified_by}`
          : `report.subagents has no verified_by entry for ${order.id}`,
      });
    } else {
      clauses.push({ clause, ok: false, detail: `unknown clause type ${clause.type}` });
    }
  }
  return { ok: clauses.every((c) => c.ok), clauses };
}

// reconcile(ctx {root, config, waveBundle, ledger, report, factsFor})
//   -> { invariant: [...], completeness: [...], notes: [...] }
// Invariant failures block at every stop (false accounting). Completeness
// failures block only when the wave claims complete.
function reconcile(ctx) {
  const { waveBundle, ledger, report } = ctx;
  const invariant = [];
  const completeness = [];
  const notes = [];
  const claims = new Map(
    (report && Array.isArray(report.orders) ? report.orders : []).map((c) => [c && c.id, c])
  );
  const dispatches = (ledger || []).filter((e) => e.tool === 'Agent');
  const scouts = new Set(
    (report && Array.isArray(report.subagents) ? report.subagents : [])
      .filter((s) => s && s.role === 'scout' && s.agent_id)
      .map((s) => s.agent_id)
  );
  const complete = waveBundle.wave.status === 'complete';

  for (const { file, hash, order, rel } of waveBundle.orders) {
    if (!order) {
      invariant.push(`order file unreadable: ${rel}`);
      continue;
    }
    for (const err of validateOrderShape(order)) invariant.push(`${order.id}: ${err}`);

    const claim = claims.get(order.id);
    if (!claim) {
      completeness.push(`${order.id}: unaccounted (no report.orders entry)`);
      continue;
    }
    if (claim.status === 'open') {
      if (!claim.reason || !String(claim.reason).trim()) {
        invariant.push(`${order.id}: declared open without a reason`);
      } else if (complete) {
        notes.push(`${order.id}: open (${claim.reason})`);
      } else {
        notes.push(`${order.id}: open so far (${claim.reason})`);
      }
      continue;
    }
    if (claim.status !== 'done') {
      invariant.push(`${order.id}: report.orders status must be "done" or "open", got ${JSON.stringify(claim.status)}`);
      continue;
    }

    // Claimed done: every clause needs evidence now.
    const facts = ctx.factsFor(order.base || waveBundle.wave.base || ctx.config.base);
    const evaluation = evaluateOrder(order, { facts, ledger, report, base: order.base });
    for (const c of evaluation.clauses) {
      if (!c.ok) invariant.push(`${order.id}: done_when failed: ${c.detail}`);
      else notes.push(`${order.id}: ${c.detail}`);
    }

    // A subagent order claimed done must have been dispatched (or reassigned).
    if (order.dispatch === 'subagent' && claim.executed_by !== 'parent') {
      const tagged = dispatches.some((d) => (d.order_tags || []).some((t) => t.id === order.id));
      if (!tagged) invariant.push(`${order.id}: claimed done but never dispatched to a subagent`);
    }
    void hash;
  }

  // Every dispatch maps to an order it was handed, at the hash it was handed.
  for (const d of dispatches) {
    const tags = d.order_tags || [];
    if (tags.length === 0) {
      if (!scouts.has(d.agent_id)) {
        invariant.push(`naked dispatch: agent ${d.agent_id || '(unknown)'} (${d.title || 'no title'}) has no order and is not declared a scout`);
      } else {
        notes.push(`scout dispatch: ${d.title || d.agent_id}`);
      }
      continue;
    }
    for (const tag of tags) {
      const entry = waveBundle.orders.find((o) => o.order && o.order.id === tag.id);
      if (!entry) {
        invariant.push(`naked dispatch: tag ${tag.id} references an order not in the wave`);
      } else if (entry.hash && tag.hash !== entry.hash) {
        invariant.push(`order changed after dispatch: ${tag.id} was handed hash ${tag.hash}, is now ${entry.hash}`);
      }
    }
  }

  return { invariant, completeness, notes };
}

module.exports = {
  loadWave,
  validateOrderShape,
  evaluateOrder,
  commandEvidence,
  orderTags,
  hashFile,
  reconcile,
};
