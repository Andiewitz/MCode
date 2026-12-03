import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SESSION_TABS, readSession, writeSession } from '../src/session.js';

test('writeSession stores tabs per project without touching other projects', () => {
  const first = writeSession({}, '/a', { paths: ['/a/x.js', '/a/y.js'], active: '/a/y.js' });
  const second = writeSession(first, '/b', { paths: ['/b/z.rs'], active: '/b/z.rs' });

  assert.deepEqual(second.projects['/a'], { paths: ['/a/x.js', '/a/y.js'], active: '/a/y.js' });
  assert.deepEqual(second.projects['/b'], { paths: ['/b/z.rs'], active: '/b/z.rs' });
});

test('readSession falls back to the first tab when the active path is gone', () => {
  const raw = { projects: { '/a': { paths: ['/a/x.js', '/a/y.js'], active: '/a/gone.js' } } };
  assert.deepEqual(readSession(raw, '/a'), { paths: ['/a/x.js', '/a/y.js'], active: '/a/x.js' });
});

test('readSession rejects junk entries instead of throwing', () => {
  assert.equal(readSession({}, '/a'), null);
  assert.equal(readSession({ projects: [] }, '/a'), null);
  assert.equal(readSession({ projects: { '/a': { paths: 'nope' } } }, '/a'), null);
  assert.equal(readSession({ projects: { '/a': { paths: [] } } }, '/a'), null);
  assert.deepEqual(readSession({ projects: { '/a': { paths: ['/a/x', 42, ''] } } }, '/a'), {
    paths: ['/a/x'],
    active: '/a/x',
  });
});

test('writeSession drops duplicates of nothing but caps the tab list', () => {
  const paths = Array.from({ length: MAX_SESSION_TABS + 4 }, (_, index) => `/p/${index}.js`);
  const store = writeSession({}, '/p', { paths, active: `/p/${MAX_SESSION_TABS + 3}.js` });
  assert.equal(store.projects['/p'].paths.length, MAX_SESSION_TABS);
  // The active path fell outside the cap, so the first kept tab takes over.
  assert.equal(store.projects['/p'].active, '/p/0.js');
});

test('writeSession deletes the entry when no tabs remain', () => {
  const store = writeSession({ projects: { '/a': { paths: ['/a/x'] } } }, '/a', { paths: [] });
  assert.deepEqual(store.projects, {});
});

test('writeSession ignores an empty root', () => {
  const store = writeSession({ projects: {} }, '', { paths: ['/a/x'] });
  assert.deepEqual(store.projects, {});
});
