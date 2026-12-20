import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { datedChangelog, main, outdated, tagCommands, withVersion } from '../scripts/release.mjs';

const LOG = '# Changelog\n\n## Unreleased\n\n- Fixed a route.\n\n## 1.0.0 (2026-01-01)\n\n- Old.\n';

test('prepare dates the Unreleased section and keeps the older sections', () => {
  assert.equal(
    datedChangelog(LOG, '1.1.0', '2026-02-01'),
    '# Changelog\n\n## 1.1.0 (2026-02-01)\n\n- Fixed a route.\n\n## 1.0.0 (2026-01-01)\n\n- Old.\n',
  );
});

test('the dated heading matches the one release.yml looks for', () => {
  const dated = datedChangelog(LOG, '1.1.0', '2026-02-01');
  // The same pattern as the "Read release metadata" step of .github/workflows/release.yml.
  assert.match(dated, new RegExp(`^## ${'1.1.0'.replaceAll('.', '\\.')} \\(\\d{4}-\\d{2}-\\d{2}\\)$`, 'm'));
});

test('prepare refuses a changelog with an empty or missing Unreleased section', () => {
  assert.throws(() => datedChangelog('# Changelog\n\n## Unreleased\n\n## 1.0.0 (2026-01-01)\n', '1.1.0', 'd'), /empty/);
  assert.throws(() => datedChangelog('# Changelog\n\n## 1.0.0 (2026-01-01)\n', '1.1.0', 'd'), /no "## Unreleased"/);
});

test('prepare refuses a version that already has a section, so a rerun cannot release it twice', () => {
  const once = datedChangelog(LOG, '1.1.0', '2026-02-01');
  assert.throws(
    () => datedChangelog(`# Changelog\n\n## Unreleased\n\n- New.\n\n${once.slice(13)}`, '1.1.0', 'd'),
    /already/,
  );
});

test('the version is replaced in both real manifests without touching their formatting', () => {
  for (const file of ['package.json', '.claude-plugin/plugin.json']) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const next = withVersion(text, '99.0.0');
    assert.equal(JSON.parse(next).version, '99.0.0', file);
    assert.equal(next.split('\n').length, text.split('\n').length, file);
    assert.deepEqual({ ...JSON.parse(next), version: undefined }, { ...JSON.parse(text), version: undefined }, file);
  }
});

test('the tag command signs the merge commit with the router message', () => {
  assert.equal(tagCommands('1.1.0', 'abc123')[0], 'git tag -s v1.1.0 abc123 -m "router 1.1.0"');
});

test('install reports each copy that stayed on another version, and refuses when Router is not installed', () => {
  const copies = (...versions) => ({
    plugins: { 'router@alexei-led-claude-router': versions.map(([scope, version]) => ({ scope, version })) },
  });
  assert.deepEqual(outdated(copies(['user', '1.1.0'], ['project', '1.0.0']), '1.1.0'), ['project 1.0.0']);
  assert.deepEqual(outdated(copies(['user', '1.1.0']), '1.1.0'), []);
  assert.throws(() => outdated({ plugins: {} }, '1.1.0'), /not installed/);
});

test('a missing step or a version that is not semver prints usage and changes nothing', async () => {
  assert.equal(await main([]), 2);
  assert.equal(await main(['prepare', 'v1.1']), 2);
  assert.equal(await main(['publish', '1.1.0']), 2);
});
