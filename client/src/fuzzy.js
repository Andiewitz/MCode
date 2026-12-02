// Ranking for the command palette's file quick-open.
//
// Matching is basename-first on purpose: someone typing "main" means main.js,
// not four letters scattered across src-tauri/gen/schemas/linux-schema.json.
// A query with a path separator switches to matching the relative path, so
// "src/main" and "features/file" still work.

import { baseName, pathDepth } from './path.js';

const BOUNDARIES = '/\\_-. ';
// Gaps cost a point per skipped character, capped so one long jump cannot
// swamp everything the matched characters earned.
const MAX_GAP_PENALTY = 12;

function isBoundary(ch) {
  return ch === undefined || BOUNDARIES.includes(ch);
}

function stem(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

function extension(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1) : '';
}

/**
 * Best alignment score of `query` inside `text`, or 0 when `query` is not a
 * subsequence of it. Runs and word starts score up, skipped characters down.
 */
export function matchScore(query, text) {
  const q = String(query ?? '').toLowerCase();
  const t = String(text ?? '').toLowerCase();
  if (!q) return 1;
  if (q.length > t.length) return 0;

  let best = 0;
  for (let start = 0; start < t.length; start++) {
    if (t[start] !== q[0]) continue;
    let score = 0;
    let streak = 0;
    let ti = start;
    for (let qi = 0; qi < q.length; qi++) {
      if (qi > 0) {
        ti += 1;
        let gap = 0;
        while (ti < t.length && t[ti] !== q[qi]) {
          ti++;
          gap++;
        }
        if (ti >= t.length) {
          score = 0;
          break;
        }
        score -= Math.min(gap, MAX_GAP_PENALTY);
        if (gap > 0) streak = 0;
      }
      let bonus = 1;
      if (isBoundary(t[ti - 1])) bonus += 8;
      if (streak > 0) bonus += 4 * Math.min(streak, 4);
      score += bonus;
      streak++;
    }
    if (score > best) best = score;
  }
  return Math.max(best, 0);
}

/**
 * Name-shaped preferences on top of alignment: the whole name, then the stem,
 * then a prefix, then a mid-name hit; and "md" or "js" means the extension.
 */
function nameBonus(name, needle) {
  const root = stem(name);
  const ext = extension(name);
  let bonus = 0;
  if (name === needle) bonus += 400;
  else if (root === needle) bonus += 260;
  else if (name.startsWith(needle)) bonus += 160;
  else if (name.includes(needle)) bonus += 90;
  if (ext === needle) bonus += 220;
  else if (ext.startsWith(needle)) bonus += 140;
  return bonus;
}

/**
 * Files ranked for `query`. A query with a separator matches the path;
 * otherwise it matches file names. Ties go to shallower files, then
 * alphabetically, so results are stable.
 */
export function rankFiles(query, files) {
  const q = String(query ?? '').trim();
  if (!q) return [...files];
  const needle = q.toLowerCase();
  const pathQuery = /[/\\]/.test(needle);

  const scored = [];
  for (const file of files) {
    const rel = String(file.rel);
    let score = 0;

    if (pathQuery) {
      const text = rel.toLowerCase();
      const raw = matchScore(needle, text);
      if (raw <= 0) continue;
      score = raw + (text === needle ? 400 : 0);
    } else {
      const name = baseName(rel).toLowerCase();
      const raw = matchScore(needle, name);
      if (raw <= 0) continue;
      score = raw + nameBonus(name, needle);
    }

    scored.push({ file, score, depth: pathDepth(rel) });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score || a.depth - b.depth || String(a.file.rel).localeCompare(String(b.file.rel))
  );
  return scored.map((entry) => entry.file);
}

/** Generic ranking for labelled items (the command list). */
export function rank(query, items, getText = (item) => item.label ?? '') {
  if (!String(query ?? '').trim()) return [...items];
  const scored = [];
  for (const item of items) {
    const text = getText(item);
    const score = matchScore(query, text);
    if (score <= 0) continue;
    scored.push({ item, score, text });
  }
  scored.sort(
    (a, b) => b.score - a.score || a.text.length - b.text.length || a.text.localeCompare(b.text)
  );
  return scored.map((entry) => entry.item);
}
