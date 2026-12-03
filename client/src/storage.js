// localStorage helpers shared by the shell modules. Reads are defensive:
// corrupt or unavailable storage falls back to defaults; writes are
// best-effort so the app still works with storage blocked.

export const KEYS = {
  SHELL: 'mcode.shell',
  THEME: 'mcode.theme',
  EDITOR: 'mcode.editor',
  SEARCH: 'mcode.search',
  PROJECT: 'mcode.project',
  PROJECTS: 'mcode.projects',
  TREE: 'mcode.tree',
  SESSION: 'mcode.session',
};

export function readJson(key, fallback) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '');
    if (raw && typeof raw === 'object') return { ...fallback, ...raw };
  } catch {
    // fall through
  }
  return { ...fallback };
}

export function readStringArray(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '');
    if (Array.isArray(raw)) return raw.filter((value) => typeof value === 'string' && value);
  } catch {
    // corrupt or missing — start fresh
  }
  return [];
}

export function persist(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable — session-only state
  }
}
