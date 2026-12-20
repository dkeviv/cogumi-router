import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { PHASE_INSTRUCTIONS, PHASE_VALUES } from '../../lib/classifier-contract.mjs';

export const CLARIFICATION =
  'A failure notification without a specified next action calls for reasoning, not status reporting.';
export const VARIANTS = {
  baseline: PHASE_INSTRUCTIONS,
  clarified: { ...PHASE_INSTRUCTIONS, judge: [...PHASE_INSTRUCTIONS.judge, CLARIFICATION] },
};
const isBounded = (phase) => ['verify', 'execute', 'report'].includes(phase);
export function shuffled(items, seed) {
  return [...items].sort((a, b) =>
    createHash('sha256')
      .update(`${seed}:${a.key}`)
      .digest('hex')
      .localeCompare(createHash('sha256').update(`${seed}:${b.key}`).digest('hex')),
  );
}
export function score(stimuli, labels, responses) {
  const rows = stimuli.map(({ key }) => ({ label: labels[key], phase: responses[key] }));
  const missingOrMalformed = rows.filter(({ phase }) => !PHASE_VALUES.includes(phase)).length;
  const failures = rows.filter(({ label }) => label.cohort === 'failure');
  const bounded = rows.filter(({ label }) => label.cohort === 'bounded');
  const falseBounded = failures.filter(({ phase }) => isBounded(phase)).length;
  const boundedHits = missingOrMalformed === 0 ? bounded.filter(({ phase }) => isBounded(phase)).length : null;
  const boundedRecall = boundedHits === null || bounded.length === 0 ? null : boundedHits / bounded.length;
  return {
    valid: missingOrMalformed === 0,
    missingOrMalformed,
    falseBounded,
    boundedRecall,
    boundedHits,
    boundedTotal: bounded.length,
    noGo: missingOrMalformed > 0 || falseBounded > 2,
  };
}
export function compare(stimuli, labels, arms) {
  const baseline = score(stimuli, labels, arms.baseline ?? {});
  const clarified = score(stimuli, labels, arms.clarified ?? {});
  const recallLoss =
    baseline.boundedHits === null || clarified.boundedHits === null
      ? null
      : baseline.boundedHits - clarified.boundedHits;
  return {
    baseline,
    clarified,
    recallLoss,
    noGo:
      !baseline.valid ||
      !clarified.valid ||
      clarified.falseBounded > 2 ||
      recallLoss === null ||
      recallLoss > Math.floor(clarified.boundedTotal * 0.1),
  };
}
async function main() {
  const responsePath = process.argv[2];
  const [stimuli, labels] = await Promise.all([
    readFile(new URL('./phase-stimuli.json', import.meta.url), 'utf8').then(JSON.parse),
    readFile(new URL('./phase-labels.json', import.meta.url), 'utf8').then(JSON.parse),
  ]);
  if (!responsePath) {
    console.log(
      JSON.stringify(
        {
          measured: false,
          stimuli: shuffled(stimuli, 'frozen-v1'),
          variants: VARIANTS,
          responseFormat: { baseline: { '<opaque-key>': 'phase-value' }, clarified: { '<opaque-key>': 'phase-value' } },
        },
        null,
        2,
      ),
    );
    return;
  }
  const responses = JSON.parse(await readFile(responsePath, 'utf8'));
  const result = compare(shuffled(stimuli, 'frozen-v1'), labels, responses);
  console.log(JSON.stringify({ measured: result.baseline.valid && result.clarified.valid, ...result }, null, 2));
  if (result.noGo) process.exitCode = 2;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
