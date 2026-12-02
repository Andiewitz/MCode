// Fuzzy matching for the command palette. Kept free of DOM/IPC so the ranking
// can be unit tested: a later character match is worth less than a run of
// adjacent matches or a match right after a path separator, which is what
// makes "mj" land on "main.js" instead of "jsconfig.json".

function isBoundary(ch) {
  return ch === undefined || '/\\_-. '.includes(ch);
}

/** Score `query` against `text`; -1 means it is not a subsequence match. */
export function fuzzyScore(query, text) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return 1;
  const t = String(text ?? '').toLowerCase();
  let qi = 0;
  let score = 0;
  let streak = 0;

  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] !== q[qi]) {
      streak = 0;
      continue;
    }
    let bonus = 1;
    if (ti === 0 || isBoundary(t[ti - 1])) bonus += 9;
    if (streak > 0) bonus += Math.min(streak, 6) * 2;
    score += bonus;
    streak++;
    qi++;
  }
  if (qi < q.length) return -1;
  // Of two equal matches, prefer the shorter (more specific) candidate.
  return score - Math.min(t.length, 80) * 0.1;
}

/** Items whose text matches `query`, best first. Keeps input order when empty. */
export function rank(query, items, getText = (item) => item.label ?? '') {
  if (!String(query ?? '').trim()) return [...items];
  const scored = [];
  for (const item of items) {
    const text = getText(item);
    const score = fuzzyScore(query, text);
    if (score < 0) continue;
    scored.push({ item, score, text });
  }
  scored.sort(
    (a, b) => b.score - a.score || a.text.length - b.text.length || a.text.localeCompare(b.text)
  );
  return scored.map((entry) => entry.item);
}
