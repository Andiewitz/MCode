// Session restore: which tabs were open, per project.
//
// Stored as `{ projects: { "/path/to/project": { paths, active } } }` under
// one localStorage key. The shape is read defensively — a hand-edited or
// half-written entry must not stop the app from starting.

export const MAX_SESSION_TABS = 16;

function projects(raw) {
  const list = raw?.projects;
  return list && typeof list === 'object' && !Array.isArray(list) ? list : {};
}

/** The saved tabs for `root`, normalised, or null when there is nothing usable. */
export function readSession(raw, root) {
  if (!root) return null;
  const entry = projects(raw)[root];
  if (!entry || !Array.isArray(entry.paths)) return null;
  const paths = entry.paths
    .filter((path) => typeof path === 'string' && path)
    .slice(0, MAX_SESSION_TABS);
  if (paths.length === 0) return null;
  const active =
    typeof entry.active === 'string' && paths.includes(entry.active) ? entry.active : paths[0];
  return { paths, active };
}

/** New store value with `root`'s session replaced (or removed when empty). */
export function writeSession(raw, root, session) {
  const next = { ...projects(raw) };
  if (!root) return { projects: next };
  const paths = (session?.paths ?? [])
    .filter((path) => typeof path === 'string' && path)
    .slice(0, MAX_SESSION_TABS);
  if (paths.length === 0) {
    delete next[root];
    return { projects: next };
  }
  next[root] = {
    paths,
    active: paths.includes(session?.active) ? session.active : paths[0],
  };
  return { projects: next };
}
