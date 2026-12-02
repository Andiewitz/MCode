import test from 'node:test';
import assert from 'node:assert/strict';
import { collectFiles } from '../src/file-index.js';

const walker = (map) => async (rootPath, max) => {
  const entries = map[rootPath] ?? [];
  return entries.slice(0, max);
};

test('collectFiles maps the core walk into shallow-first sorted entries', async () => {
  const walk = walker({
    '/root': [
      { name: 'core.rs', path: '/root/src/deep/core.rs' },
      { name: 'main.js', path: '/root/main.js' },
      { name: 'app.js', path: '/root/src/app.js' },
    ],
  });
  const files = await collectFiles('/root', { walk });
  assert.deepEqual(
    files.map((file) => file.rel),
    ['main.js', 'src/app.js', 'src/deep/core.rs']
  );
  assert.deepEqual(files[1], { name: 'app.js', path: '/root/src/app.js', rel: 'src/app.js' });
});

test('collectFiles drops duplicates and passes the cap to the walk', async () => {
  let askedFor = 0;
  const walk = async (rootPath, max) => {
    askedFor = max;
    return [
      { name: 'a.js', path: '/root/a.js' },
      { name: 'a.js', path: '/root/a.js' },
      { name: 'b.js', path: '/root/b.js' },
      { name: 'c.js', path: '/root/c.js' },
    ].slice(0, max);
  };
  const files = await collectFiles('/root', { max: 3, walk });
  assert.equal(askedFor, 3);
  assert.deepEqual(files.map((file) => file.rel), ['a.js', 'b.js']);
});

test('collectFiles tolerates an empty walk', async () => {
  const files = await collectFiles('/root', { walk: async () => [] });
  assert.deepEqual(files, []);
});
