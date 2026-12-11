'use strict';

// Minimal gitignore-flavored glob matcher. Supported syntax:
//   **  any number of path segments (including none)
//   *   any characters except / within one segment
//   ?   one character except /
// Patterns containing / are anchored to the repository root.
// Patterns without / match the basename at any depth (gitignore rule),
// so "*.log" matches "debug.log" and "logs/debug.log", while
// "CODEOWNERS" matches only files named CODEOWNERS.

function matchSegments(patternSegs, pathSegs) {
  // Dynamic programming match with backtracking for **.
  const memo = new Set();
  function walk(p, s) {
    const key = p + ':' + s;
    if (memo.has(key)) return false;
    memo.add(key);
    if (p === patternSegs.length) return s === pathSegs.length;
    const pat = patternSegs[p];
    if (pat === '**') {
      for (let k = s; k <= pathSegs.length; k++) {
        if (walk(p + 1, k)) return true;
      }
      return false;
    }
    if (s >= pathSegs.length) return false;
    if (!matchSegment(pat, pathSegs[s])) return false;
    return walk(p + 1, s + 1);
  }
  return walk(0, 0);
}

function matchSegment(pat, str) {
  // Regex translation scoped to one segment: * and ? do not cross /.
  let re = '^';
  for (const ch of pat) {
    if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  re += '$';
  return new RegExp(re).test(str);
}

function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

function matchPattern(pattern, relPath) {
  const path = toPosix(relPath);
  let pat = toPosix(pattern).replace(/^\.\/$/, '.').replace(/^\.\//, '');
  // gitignore semantics: a trailing slash names a directory; everything
  // inside it matches ("docs/" behaves like "docs/**").
  if (pat.endsWith('/')) pat += '**';
  const segs = pat.split('/').filter((s, i, a) => !(s === '' && i === a.length - 1));
  if (!pat.includes('/')) {
    // Basename rule: match the file's basename anywhere in the tree.
    const base = path.split('/').pop();
    return matchSegment(pat, base);
  }
  return matchSegments(segs, path.split('/'));
}

// Returns true when relPath matches any pattern in the list.
function matchAny(patterns, relPath) {
  return (patterns || []).some((p) => matchPattern(p, relPath));
}

module.exports = { matchPattern, matchAny };
