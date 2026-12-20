import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULTS } from '../lib/config.mjs';
import { graphicalKit } from '../lib/ui/graphical/kit.mjs';
import { graphicalNow } from '../lib/ui/graphical/now.mjs';
import { nowOf } from '../lib/ui/model/now.mjs';
import { kit } from '../lib/ui/terminal/kit.mjs';
import { terminalNow } from '../lib/ui/terminal/now.mjs';
import { CLAUDE, ROUTED } from './band-states.mjs';
import { byKey, ELEMENTS, recorder, texts } from './harness.mjs';

for (const surface of ['terminal', 'graphical'])
  for (const columns of [40, 60]) {
    test(`${surface} ${columns}: decision evidence and controls`, () => {
      const calls = [];
      const { actions } = recorder();
      const model = nowOf({ config: DEFAULTS, view: ROUTED, usage: CLAUDE, actions, now: 0 });
      Object.assign(model.next, {
        billing: 'plan',
        explanation: ['Auto target · Sonnet high', 'Dwell met · no fresh check'],
        details: { key: 'route-details', label: 'Hide candidates', hotkey: 'd', press: () => calls.push('details') },
        candidates: ['sonnet@high · 2.5 · plan · target'],
        pendingEffort: 'Opus high · cache shared',
        efforts: [{ key: 'effort-up', label: '+', press: () => calls.push('up') }],
      });
      const tree =
        surface === 'terminal'
          ? terminalNow(kit(ELEMENTS), model, { columns, now: 0 })
          : graphicalNow(graphicalKit(ELEMENTS), model, { columns, now: 0 });
      const root = ELEMENTS.Box({ children: tree });
      const words = texts(root).join(' ');
      for (const word of ['plan', 'Auto target', 'Dwell met', 'sonnet@high', 'Effort', 'cache shared'])
        assert.ok(words.includes(word), word);
      for (const key of ['route-details', 'effort-up']) {
        assert.ok(byKey(root, key));
        byKey(root, key).props.onPress();
      }
      assert.deepEqual(calls, ['details', 'up']);
    });
  }
