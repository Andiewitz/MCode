import test from 'node:test';
import assert from 'node:assert/strict';
import { collectFiles } from '../src/file-index.js';

// Fake `fs_list_dir`: a map of directory path to its entries.
function lister(map) {
  return async (path) => {
    const entries = map[path];
    if (!entries) throw new Error(`unreadable: ${path}`);
    return entries.map((entry) =>
      typeof entry === 'string'
        ? { name: entry, path: `${path}/${entry}`, is_dir: false }
        : { name: entry.dir, path: `${path}/${entry.dir}`, is_dir: true }
    );
  };
}

const project = {
  '/root': ['README.md', 'main.js', { dir: 'src' }, { dir: 'node_modules' }, { dir: '.git' }],
  '/root/src': ['app.js', { dir: 'deep' }],
  '/root/src/deep': ['core.rs'],
  '/root/node_modules': ['dep.js'],
  '/root/.git': ['HEAD'],
};

test('collectFiles walks nested directories and skips noise directories', async () => {
  const files = await collectFiles('/root', { list: lister(project) });
  assert.deepEqual(
    files.map((file) => file.rel),
    ['main.js', 'README.md', 'src/app.js', 'src/deep/core.rs']
  );
  assert.equal(files[2].name, 'app.js');
  assert.equal(files[2].path, '/root/src/app.js');
});

test('collectFiles survives unreadable directories and keeps walking', async () => {
  const map = {
    '/root': ['a.js', { dir: 'locked' }, { dir: 'src' }],
    // '/root/locked' is absent, so listing it rejects.
    '/root/src': ['b.js'],
  };
  const files = await collectFiles('/root', { list: lister(map) });
  assert.deepEqual(files.map((file) => file.rel), ['a.js', 'src/b.js']);
});

test('collectFiles stops at the file cap', async () => {
  const map = {
    '/root': ['a.js', 'b.js', 'c.js'],
    '/root/a.js': [],
    '/root/b.js': [],
    '/root/c.js': [],
  };
  const files = await collectFiles('/root', { max: 2, list: lister(map) });
  assert.equal(files.length, 2);
});

test('a rebuild reflects files added or removed on disk', async () => {
  const before = {
    '/root': ['old.js', { dir: 'src' }],
    '/root/src': ['keep.js'],
  };
  const first = await collectFiles('/root', { list: lister(before) });
  assert.deepEqual(first.map((file) => file.rel), ['old.js', 'src/keep.js']);

  // Same project after an external `git checkout`: one file gone, one added.
  const after = {
    '/root': ['new.js', { dir: 'src' }],
    '/root/src': ['keep.js', 'added.js'],
  };
  const second = await collectFiles('/root', { list: lister(after) });
  assert.deepEqual(second.map((file) => file.rel), [
    'new.js',
    'src/added.js',
    'src/keep.js',
  ]);
});

test('collectFiles honours the concurrency limit', async () => {
  const map = { '/root': [] };
  for (let i = 0; i < 20; i++) {
    map['/root'].push({ dir: `d${i}` });
    map[`/root/d${i}`] = [`f${i}.js`];
  }
  let inFlight = 0;
  let peak = 0;
  const list = async (path) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 1));
    inFlight -= 1;
    return lister(map)(path);
  };
  const files = await collectFiles('/root', { concurrency: 4, list });
  assert.equal(files.length, 20);
  assert.ok(peak <= 4, `peaked at ${peak} concurrent listings`);
});
