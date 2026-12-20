// The pull-request rules that CI checks (.github/workflows/pr-rules.yml), so they need no reminder in AGENTS.md:
// a change to shipped code (`lib/`, `hooks/`) adds a CHANGELOG line under `## Unreleased`, and only the maintainer's
// `release/*` branch sets the version. The `skip-changelog` label skips the first rule for a change users cannot see,
// such as a refactor. Run locally: npm run pr:check [base], where base defaults to origin/main.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const SHIPPED = /^(lib|hooks)\//;
const VERSIONED = ['package.json', '.claude-plugin/plugin.json'];
const SKIP_LABEL = 'skip-changelog';

/** The non-blank lines of the `## Unreleased` section, without its heading. */
export function unreleased(changelog) {
  const lines = changelog.split('\n');
  const start = lines.findIndex((line) => line.trim() === '## Unreleased');
  if (start < 0) return [];
  const next = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  return lines.slice(start + 1, next < 0 ? undefined : next).filter((line) => line.trim() !== '');
}

/**
 * @param {{ files: string[], branch: string, fromFork: boolean, labels: string[],
 *   base: { changelog: string, versions: (string | undefined)[] },
 *   head: { changelog: string, versions: (string | undefined)[] } }} pr
 * @returns {string[]} one sentence per broken rule
 */
export function problems(pr) {
  // A release branch moves Unreleased into a dated section and sets the version; release.yml checks both at tag time.
  // A bot branch (prices.yml's bot/prices) cannot write a line in the user's words; its PR is reviewed by hand.
  // Only this repository's own branches: a fork picks its branch name, so `release/x` there must not skip the rules.
  if (!pr.fromFork && (pr.branch.startsWith('release/') || pr.branch.startsWith('bot/'))) return [];
  const found = [];
  const before = new Set(unreleased(pr.base.changelog));
  const added = unreleased(pr.head.changelog).filter((line) => !before.has(line));
  if (pr.files.some((file) => SHIPPED.test(file)) && !pr.labels.includes(SKIP_LABEL) && added.length === 0)
    found.push(
      `lib/ or hooks/ changed, but CHANGELOG.md has no new line under "## Unreleased". Add one in the user's words, or label the PR ${SKIP_LABEL} if users cannot see the change.`,
    );
  VERSIONED.forEach((file, i) => {
    if (pr.base.versions[i] !== pr.head.versions[i])
      found.push(`${file} changes the version; only a release/* branch sets it.`);
  });
  return found;
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

function side(rev) {
  return {
    changelog: git('show', `${rev}:CHANGELOG.md`),
    versions: VERSIONED.map((file) => JSON.parse(git('show', `${rev}:${file}`)).version),
  };
}

export function main(args) {
  const base = git('merge-base', args[0] ?? 'origin/main', 'HEAD').trim();
  const found = problems({
    files: git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean),
    branch: process.env.PR_BRANCH || git('rev-parse', '--abbrev-ref', 'HEAD').trim(),
    fromFork: process.env.PR_FROM_FORK === 'true',
    labels: JSON.parse(process.env.PR_LABELS || '[]'),
    base: side(base),
    head: side('HEAD'),
  });
  for (const problem of found) console.error(`pr-check: ${problem}`);
  return found.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = main(process.argv.slice(2));
