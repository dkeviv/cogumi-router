import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pictures } from '../scripts/render-doc-images.mjs';

for (const [file, svg] of pictures)
  test(`docs/${file} shows the current terminal UI`, () => {
    const committed = readFileSync(new URL(`../docs/${file}`, import.meta.url), 'utf8');
    assert.ok(committed === svg, `docs/${file} is stale; run npm run docs:images and commit the pictures`);
  });
