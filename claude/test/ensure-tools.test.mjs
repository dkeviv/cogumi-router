import assert from 'node:assert/strict';
import test from 'node:test';
import { stale } from '../scripts/ensure-tools.mjs';

const tools = (installed) => (file) => {
  if (file === 'package.json') return { devDependencies: { '@biomejs/biome': '2.0.0', typescript: '7.0.0' } };
  const version = installed[file.replace(/^node_modules\/|\/package\.json$/g, '')];
  if (!version) throw new Error('ENOENT');
  return { version };
};

test('tools at their pinned versions are not installed again', () => {
  assert.deepEqual(stale(tools({ '@biomejs/biome': '2.0.0', typescript: '7.0.0' })), []);
});

test('a missing tool and a tool at another version are both stale', () => {
  assert.deepEqual(stale(tools({})), ['@biomejs/biome', 'typescript']);
  assert.deepEqual(stale(tools({ '@biomejs/biome': '1.9.0', typescript: '7.0.0' })), ['@biomejs/biome']);
});
