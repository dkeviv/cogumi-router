import assert from 'node:assert/strict';
import { test } from 'node:test';
import { argumentHint, routerSuggestions } from '../lib/subcommands.mjs';

test('effort controls are discoverable in help and autocomplete', () => {
  assert.match(argumentHint(), /effort <up\|down\|cancel>/);
  const rows = routerSuggestions({ text: '/router effort', start: 8, token: 'effort' });
  assert.deepEqual(
    rows.map((row) => row.text),
    ['effort up', 'effort down', 'effort cancel'],
  );
});
