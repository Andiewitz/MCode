import test from 'node:test';
import assert from 'node:assert/strict';
import { entryMenuItems } from '../src/context-menu.js';

test('file entries get create, rename, copy, terminal and delete', () => {
  const ids = entryMenuItems({ name: 'main.rs', path: '/p/main.rs', is_dir: false }).map(
    (item) => item.id
  );
  assert.deepEqual(ids, [
    'new-file',
    'new-folder',
    'rename',
    'copy-path',
    'reveal-terminal',
    'delete',
  ]);
});

test('directories additionally offer search in folder', () => {
  const ids = entryMenuItems({ name: 'src', path: '/p/src', is_dir: true }).map((item) => item.id);
  assert.deepEqual(ids, [
    'new-file',
    'new-folder',
    'rename',
    'copy-path',
    'search-in-folder',
    'reveal-terminal',
    'delete',
  ]);
});

test('the project root can create files but not be renamed or deleted', () => {
  const items = entryMenuItems({ name: 'p', path: '/p', is_dir: true }, { isRoot: true });
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  assert.equal(byId['new-file'].disabled, undefined);
  assert.equal(byId.rename.disabled, true);
  assert.equal(byId.delete.disabled, true);
});

test('delete is the destructive entry and carries a hint', () => {
  const remove = entryMenuItems({ name: 'a', path: '/p/a', is_dir: false }).find(
    (item) => item.id === 'delete'
  );
  assert.equal(remove.id, 'delete');
  assert.equal(remove.danger, true);
  assert.equal(remove.hint, 'Trash');
});
