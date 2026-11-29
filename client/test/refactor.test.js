import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeElement } from './helpers/dom.js';
import { baseName, prettyRemote } from '../src/path.js';
import { KEYS, persist, readJson, readStringArray } from '../src/storage.js';

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    clear: () => map.clear(),
  };
}

test('baseName handles unix, windows, and trailing separators', () => {
  assert.equal(baseName('/home/me/project'), 'project');
  assert.equal(baseName('/home/me/project/'), 'project');
  assert.equal(baseName('C:\\Users\\me\\project'), 'project');
  assert.equal(baseName('project'), 'project');
  assert.equal(baseName(''), '');
});

test('prettyRemote shortens github remotes and strips .git', () => {
  assert.equal(prettyRemote('https://github.com/acme/mcode.git'), 'acme/mcode');
  assert.equal(prettyRemote('git@github.com:acme/mcode.git'), 'acme/mcode');
  assert.equal(
    prettyRemote('https://gitlab.com/acme/mcode.git'),
    'https://gitlab.com/acme/mcode'
  );
});

test('readJson merges stored values over defaults and tolerates corruption', () => {
  globalThis.localStorage = fakeStorage();

  assert.deepEqual(readJson(KEYS.SHELL, { side: 'files', bottom: 'terminal' }), {
    side: 'files',
    bottom: 'terminal',
  });

  persist(KEYS.SHELL, { side: 'search' });
  assert.deepEqual(readJson(KEYS.SHELL, { side: 'files', bottom: 'terminal' }), {
    side: 'search',
    bottom: 'terminal',
  });

  localStorage.setItem(KEYS.SHELL, '{not json');
  assert.deepEqual(readJson(KEYS.SHELL, { side: 'files' }), { side: 'files' });
});

test('readStringArray keeps only non-empty strings', () => {
  globalThis.localStorage = fakeStorage();
  persist(KEYS.PROJECTS, ['/a', '', 42, null, '/b']);
  assert.deepEqual(readStringArray(KEYS.PROJECTS), ['/a', '/b']);

  localStorage.setItem(KEYS.PROJECTS, '{"not":"an array"}');
  assert.deepEqual(readStringArray(KEYS.PROJECTS), []);
});

test('persist survives storage that rejects writes', () => {
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error('quota exceeded');
    },
  };
  assert.doesNotThrow(() => persist(KEYS.THEME, { theme: 'dark' }));
});

test('shell.load normalizes docking state', async () => {
  globalThis.document = { getElementById: () => new FakeElement('div') };
  const { createShell } = await import('../src/shell.js');
  const shell = createShell({
    getLayout: () => null,
    getTerminal: () => null,
    getRootPath: () => null,
    onOutputRead: () => {},
  });

  shell.load({});
  assert.equal(shell.sideTool, 'files');
  assert.equal(shell.bottomTab, 'terminal');
  assert.equal(shell.termDock, 'bottom');
  assert.equal(shell.rightOpen, false);

  shell.load({ side: 'search', bottom: 'terminal', termDock: 'right', rightOpen: true });
  assert.equal(shell.sideTool, 'search');
  assert.equal(shell.bottomTab, '');
  assert.equal(shell.termDock, 'right');
  assert.equal(shell.rightOpen, true);

  shell.load({ bottom: 'problems', termDock: 'right', rightOpen: false });
  assert.equal(shell.bottomTab, 'problems');
  assert.equal(shell.rightOpen, false);
});
