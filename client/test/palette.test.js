import test from 'node:test';
import assert from 'node:assert/strict';
import { fuzzyScore, rank } from '../src/fuzzy.js';

test('fuzzyScore matches subsequences case-insensitively', () => {
  assert.ok(fuzzyScore('mj', 'main.js') > 0);
  assert.equal(fuzzyScore('MAIN', 'main.js'), fuzzyScore('main', 'main.js'));
  assert.ok(fuzzyScore('', 'anything') > 0);
});

test('fuzzyScore rejects text that is not a subsequence', () => {
  assert.equal(fuzzyScore('xyz', 'main.js'), -1);
  assert.equal(fuzzyScore('smainjs', 'main.js'), -1);
});

test('fuzzyScore prefers adjacent and word-start matches', () => {
  assert.ok(fuzzyScore('main', 'main.js') > fuzzyScore('main', 'domain.json'));
  assert.ok(fuzzyScore('js', 'main.js') > fuzzyScore('js', 'jasons'));
});

test('rank throws away non-matches and keeps input order for an empty query', () => {
  const items = [{ label: 'alpha.js' }, { label: 'beta.rs' }, { label: 'gamma.ts' }];
  assert.deepEqual(rank('', items), items);
  assert.deepEqual(rank('gamma', items), [{ label: 'gamma.ts' }]);
  assert.deepEqual(rank('zzz', items), []);
});

test('rank puts the tightest match first', () => {
  const files = [{ rel: 'docs/alpha-test.js' }, { rel: 'app.js' }, { rel: 'src/app.ts' }];
  assert.equal(rank('app', files, (file) => file.rel)[0].rel, 'app.js');
});
