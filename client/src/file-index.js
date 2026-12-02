// Flat file index for the command palette's quick-open. The explorer tree is
// lazy, so quick-open walks the project itself: one listing per directory,
// a few directories in flight at a time, skipping the places nobody wants
// (dependencies, build output, dot dirs) and stopping at a file cap.

import { invoke } from './ipc.js';
import { pathDepth, relativeTo } from './path.js';

const MAX_FILES = 6000;
const CONCURRENCY = 8;
// Directories no quick-open user ever wants: build output, caches, deps.
const SKIP_DIRS = new Set([
  'node_modules',
  'target',
  'dist',
  'build',
  'out',
  'coverage',
  'vendor',
  'venv',
  'env',
  '__pycache__',
  'pods',
  'deriveddata',
]);

function isIndexableDir(name) {
  return !name.startsWith('.') && !SKIP_DIRS.has(name.toLowerCase());
}

const listDir = (path) => invoke('fs_list_dir', { path });

/**
 * Flat, sorted index of the files under `rootPath`: shallow files first, then
 * by path, so an unfiltered list and every tie are stable. `list` is injectable
 * so the walk can be tested without Tauri.
 */
export async function collectFiles(
  rootPath,
  { max = MAX_FILES, concurrency = CONCURRENCY, list = listDir } = {}
) {
  const files = [];
  let active = 0;
  const waiting = [];

  function acquire() {
    if (active < concurrency) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => waiting.push(resolve));
  }

  function release() {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  }

  async function walk(dir) {
    let entries;
    try {
      entries = await list(dir);
    } catch {
      return; // unreadable directory — keep walking the rest
    }

    const children = [];
    for (const entry of entries ?? []) {
      if (entry.is_dir) {
        if (isIndexableDir(entry.name)) children.push(entry.path);
      } else if (files.length < max) {
        files.push({
          name: entry.name,
          path: entry.path,
          rel: relativeTo(rootPath, entry.path),
        });
      }
    }
    if (files.length >= max) return;

    await Promise.all(
      children.map(async (child) => {
        await acquire();
        try {
          if (files.length < max) await walk(child);
        } finally {
          release();
        }
      })
    );
  }

  await walk(rootPath);
  files.sort((a, b) => pathDepth(a.rel) - pathDepth(b.rel) || a.rel.localeCompare(b.rel));
  return files;
}
