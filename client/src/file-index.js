// Flat file index for the command palette's quick-open. The explorer tree is
// lazy, so quick-open asks the core for one walk of the project. That walk is
// the project's git file list, so the project's own .gitignore decides what is
// source: generated output and ignored directories never reach the palette.

import { invoke } from './ipc.js';
import { baseName, pathDepth, relativeTo } from './path.js';

const MAX_FILES = 6000;

const walkProject = (rootPath, max) => invoke('fs_walk', { root: rootPath, max });

/**
 * Flat, sorted index of the files under `rootPath`: shallow files first, then
 * by path, so an unfiltered list and every tie are stable. `walk` is
 * injectable so the mapping can be tested without Tauri.
 */
export async function collectFiles(rootPath, { max = MAX_FILES, walk = walkProject } = {}) {
  const entries = await walk(rootPath, max);
  const files = [];
  const seen = new Set();

  for (const entry of entries ?? []) {
    const path = String(entry?.path ?? '');
    if (!path || seen.has(path)) continue;
    seen.add(path);
    files.push({
      name: entry.name || baseName(path),
      path,
      rel: relativeTo(rootPath, path),
    });
  }

  files.sort((a, b) => pathDepth(a.rel) - pathDepth(b.rel) || a.rel.localeCompare(b.rel));
  return files;
}
