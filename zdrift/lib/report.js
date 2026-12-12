'use strict';

// drift-report.json validation.
//
// The report is the agent's claim. The hook never trusts it alone:
// the attestation is the hook's own record.

const fs = require('node:fs');

const REQUIRED_FIELDS = ['session', 'head', 'base', 'verify', 'files', 'processes', 'open_items'];

function readReport(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return { ok: false, errors: [`report not found: ${file}`], report: null };
  }
  let report;
  try {
    report = JSON.parse(raw);
  } catch (err) {
    return { ok: false, errors: [`report is not valid JSON: ${err.message}`], report: null };
  }
  return { ok: true, errors: [], report };
}

function headMatches(reportHead, actualHead) {
  if (typeof reportHead !== 'string' || reportHead.length < 7) return false;
  if (reportHead === actualHead) return true;
  return actualHead.startsWith(reportHead);
}

// validate(report, { head, session, changedFiles, subagentsUsed })
//   -> { ok, errors: [], findings: { missingFiles, extraFiles } }
function validate(report, ctx) {
  const errors = [];
  const findings = { missingFiles: [], extraFiles: [] };

  if (!report || typeof report !== 'object') {
    return { ok: false, errors: ['report is not an object'], findings };
  }

  for (const field of REQUIRED_FIELDS) {
    if (!(field in report)) errors.push(`missing field: ${field}`);
  }
  if (errors.length) return { ok: false, errors, findings };

  if (typeof report.session !== 'string' || !report.session) {
    errors.push('field session must be a non-empty string');
  } else if (ctx.session && report.session !== ctx.session) {
    errors.push(`session mismatch: report says ${report.session}, this session is ${ctx.session}`);
  }

  if (ctx.head === null || ctx.head === undefined) {
    // No commits yet (fresh repository): there is no HEAD to compare against.
    if (report.head !== null && report.head !== undefined) {
      errors.push(`field head should be null: repository has no commits, report says ${report.head}`);
    }
  } else if (!headMatches(report.head, ctx.head)) {
    errors.push(`stale head: report says ${report.head}, git HEAD is ${ctx.head}`);
  }

  if (ctx.docsOnly) {
    // Docs-only repositories have no verify command; the field is optional.
    if (report.verify !== null && report.verify !== undefined && report.verify !== false) {
      errors.push('field verify must be null for docs-only work (no verify command configured)');
    }
  } else if (!report.verify || typeof report.verify !== 'object') {
    errors.push('field verify must be an object with cmd and exit');
  } else {
    if (typeof report.verify.cmd !== 'string' || !report.verify.cmd) {
      errors.push('field verify.cmd must be a non-empty string');
    }
    if (report.verify.exit !== 0) {
      errors.push(`verify did not pass: report claims exit ${report.verify.exit}`);
    }
  }

  if (!Array.isArray(report.files)) errors.push('field files must be an array');
  if (!Array.isArray(report.processes)) errors.push('field processes must be an array');
  if (!Array.isArray(report.open_items)) errors.push('field open_items must be an array');

  if (ctx.subagentsUsed && !Array.isArray(report.subagents)) {
    errors.push('field subagents is required when the parent used the Agent tool');
  }

  // Orders accounting: when a wave manifest exists, the report must carry a
  // structured entry for every order (the reconciliation check verifies the
  // claims; this validates the shape).
  if (ctx.wavePresent) {
    if (!Array.isArray(report.orders)) {
      errors.push('field orders is required when a wave manifest is present');
    } else {
      for (const claim of report.orders) {
        if (!claim || typeof claim !== 'object' || typeof claim.id !== 'string' || !claim.id) {
          errors.push('report.orders entries need a non-empty id');
          continue;
        }
        if (claim.status !== 'done' && claim.status !== 'open') {
          errors.push(`order ${claim.id}: status must be "done" or "open", got ${JSON.stringify(claim.status)}`);
        }
        if (claim.status === 'open' && (!claim.reason || !String(claim.reason).trim())) {
          errors.push(`order ${claim.id}: declared open without a reason`);
        }
      }
    }
  }

  if (Array.isArray(report.files) && Array.isArray(ctx.changedFiles)) {
    const claimed = new Set(report.files);
    const actual = new Set(ctx.changedFiles);
    for (const f of actual) if (!claimed.has(f)) findings.missingFiles.push(f);
    for (const f of claimed) if (!actual.has(f)) findings.extraFiles.push(f);
    if (findings.missingFiles.length) {
      errors.push(`files do not match the diff; missing: ${findings.missingFiles.join(', ')}`);
    }
    if (findings.extraFiles.length) {
      errors.push(`files lists paths not in the diff: ${findings.extraFiles.join(', ')}`);
    }
  }

  return { ok: errors.length === 0, errors, findings };
}

// A boundary_test note justifies deleted test files.
// Accepts "reason", { reason }, or { files: [...], reason }.
function boundaryTestReason(report) {
  if (!report || !report.boundary_test) return null;
  const bt = report.boundary_test;
  if (typeof bt === 'string') return bt;
  if (typeof bt === 'object' && typeof bt.reason === 'string' && bt.reason.trim()) return bt.reason;
  return null;
}

module.exports = { readReport, validate, boundaryTestReason, headMatches, REQUIRED_FIELDS };
