// Git panel backend: branch + change list from `git status --porcelain`,
// staging, unified diffs, and the commit flow. All through the Tauri commands
// registered in src-tauri (they shell out to the git CLI).

import { invoke } from './ipc.js';

/**
 * Returns `{ branch, changes: [{ code, path, staged }] }` or null when
 * unavailable. Never throws — callers show the empty/error state instead.
 */
export async function fetchGitStatus(rootPath) {
  if (!rootPath) return null;
  try {
    const status = await invoke('git_status', { root: rootPath });
    return status;
  } catch {
    return null;
  }
}

export async function commit(rootPath, message) {
  return invoke('git_commit', { root: rootPath, message });
}

export async function stage(rootPath, paths) {
  return invoke('git_stage', { root: rootPath, paths });
}

export async function unstage(rootPath, paths) {
  return invoke('git_unstage', { root: rootPath, paths });
}

/** Unified diff text for one repository-relative path. */
export async function diff(rootPath, path, staged) {
  return invoke('git_diff', { root: rootPath, path, staged: Boolean(staged) });
}
