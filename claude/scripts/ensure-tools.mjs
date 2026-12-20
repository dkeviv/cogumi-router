// Installs tools/ when it is missing or older than tools/package.json, so a new worktree needs no setup step.
// `check`, `typecheck`, `format` and the git hooks run it first. It is not a post-checkout hook, because checking out a
// fork's branch would then run that branch's code.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TOOLS = fileURLToPath(new URL('../tools/', import.meta.url));

/** The tools whose installed version is not the pinned one. `read` returns a JSON file under tools/, or throws. */
export function stale(read) {
  return Object.entries(read('package.json').devDependencies)
    .filter(([name, version]) => {
      try {
        return read(`node_modules/${name}/package.json`).version !== version;
      } catch {
        return true;
      }
    })
    .map(([name]) => name);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = stale((file) => JSON.parse(readFileSync(`${TOOLS}${file}`, 'utf8')));
  if (names.length > 0) {
    console.error(`ensure-tools: installing ${names.join(', ')} into tools/`);
    // npm's output goes to stderr: CI reads the stdout of `check` as annotations.
    execFileSync('npm', ['ci', '--prefix', TOOLS, '--ignore-scripts', '--prefer-offline', '--no-audit', '--no-fund'], {
      stdio: ['ignore', 2, 2],
    });
  }
}
