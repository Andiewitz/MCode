import test from 'node:test';
import assert from 'node:assert/strict';
import { passesIgnoreFilter, treeRowClass } from '../src/tree-ignore.js';

test('passesIgnoreFilter keeps ignored entries while the filter is off', () => {
  assert.equal(passesIgnoreFilter({ ignored: true }, false), true);
  assert.equal(passesIgnoreFilter({ ignored: false }, false), true);
});

test('passesIgnoreFilter drops only ignored entries when hiding', () => {
  assert.equal(passesIgnoreFilter({ ignored: true }, true), false);
  assert.equal(passesIgnoreFilter({ ignored: false }, true), true);
});

test('passesIgnoreFilter tolerates entries without an ignore flag', () => {
  assert.equal(passesIgnoreFilter({}, true), true);
  assert.equal(passesIgnoreFilter(undefined, true), true);
});

test('treeRowClass marks ignored rows without losing the base classes', () => {
  assert.equal(treeRowClass('tree-node dir', { ignored: true }), 'tree-node dir ignored');
  assert.equal(treeRowClass('tree-node file', { ignored: false }), 'tree-node file');
  assert.equal(treeRowClass('tree-node root', {}), 'tree-node root');
});
