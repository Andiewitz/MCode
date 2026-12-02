import test from 'node:test';
import assert from 'node:assert/strict';
import { matchScore, rankFiles, rank } from '../src/fuzzy.js';

const repo = [
  { rel: 'README.md' },
  { rel: 'client/src/styles.css' },
  { rel: 'client/src/main.js' },
  { rel: 'client/src/palette.js' },
  { rel: 'src-tauri/gen/schemas/linux-schema.json' },
  { rel: 'src-tauri/src/main.rs' },
  { rel: 'features/file-explorer/src/lib.rs' },
  { rel: 'docs/ROADMAP.md' },
];

test('matchScore matches subsequences case-insensitively and rejects misses', () => {
  assert.ok(matchScore('mj', 'main.js') > 0);
  assert.ok(matchScore('MAIN', 'main.js') > 0);
  assert.equal(matchScore('xyz', 'main.js'), 0);
  assert.equal(matchScore('smainjs', 'main.js'), 0);
  assert.ok(matchScore('', 'main.js') > 0);
});

test('matchScore rewards runs and word starts over scattered hits', () => {
  assert.ok(matchScore('main', 'main.js') > matchScore('main', 'domain.json'));
  assert.ok(matchScore('git', 'git-panel.js') > matchScore('git', 'digital.js'));
});

test('rankFiles keeps path-only noise out of the top hits', () => {
  const rels = rankFiles('main', repo).map((file) => file.rel);
  assert.deepEqual(rels.slice(0, 2), ['client/src/main.js', 'src-tauri/src/main.rs']);
  assert.ok(
    !rels.slice(0, 3).some((rel) => rel.includes('schemas')),
    'generated schema paths must not crowd the top hits'
  );
});

test('rankFiles treats a short query as an extension when it is one', () => {
  const files = [{ rel: 'client/package.json' }, { rel: 'client/src/dom.js' }];
  assert.deepEqual(rankFiles('js', files).map((f) => f.rel), ['client/src/dom.js', 'client/package.json']);
});

test('rankFiles ranks exact and prefix file names above loose matches', () => {
  const rels = rankFiles('main', repo).map((file) => file.rel);
  assert.equal(rels[0], 'client/src/main.js');
  assert.ok(!rels.includes('README.md'), 'an unrelated file must not match at all');
  assert.deepEqual(rankFiles('readme', repo).map((f) => f.rel), ['README.md']);
  assert.deepEqual(rankFiles('roadmap', repo).map((f) => f.rel), ['docs/ROADMAP.md']);
});

test('rankFiles only walks paths when the query contains a separator', () => {
  const rels = rankFiles('src/main', repo).map((file) => file.rel);
  assert.deepEqual(rels.slice(0, 2), ['client/src/main.js', 'src-tauri/src/main.rs']);
  assert.ok(rankFiles('gen/schemas', repo).some((f) => f.rel.includes('linux-schema')));
});

test('rankFiles is deterministic: ties break by depth then path', () => {
  const files = [{ rel: 'b/app.js' }, { rel: 'app.js' }, { rel: 'a/app.js' }];
  assert.deepEqual(rankFiles('app', files).map((f) => f.rel), ['app.js', 'a/app.js', 'b/app.js']);
  assert.deepEqual(rankFiles('', files), files);
});

test('rank keeps command order for an empty query and filters the rest', () => {
  const items = [{ label: 'Open Settings' }, { label: 'Save File' }, { label: 'Reload Window' }];
  assert.deepEqual(rank('', items), items);
  assert.deepEqual(rank('reload', items), [{ label: 'Reload Window' }]);
  assert.deepEqual(rank('zzz', items), []);
});
