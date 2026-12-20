// Installs the git hooks for `npm run setup`: one shim per tracked hook in an untracked directory under the common git
// directory, which every worktree shares, and core.hooksPath pointing there. Pointing core.hooksPath at the tracked
// scripts/git-hooks made git run any hook the checked-out branch carried, so a fork's branch could add a
// post-checkout hook and run code on `gh pr checkout`. A shim runs only its own hook from the worktree in use.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOOKS = ['pre-commit', 'pre-push'];

/** Writes the shims for the repository at `cwd` and points its core.hooksPath at them. */
export function installGitHooks(cwd) {
  const git = (...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
  const dir = join(resolve(cwd, git('rev-parse', '--git-common-dir')), 'router-hooks');
  // The plugin may live in a subdirectory of the repository (cogumi-router's claude/).
  const prefix = git('rev-parse', '--show-prefix');
  mkdirSync(dir, { recursive: true });
  for (const hook of HOOKS) {
    const file = join(dir, hook);
    writeFileSync(
      file,
      `#!/bin/sh\n# Written by npm run setup (scripts/install-git-hooks.mjs).\nexec "$(git rev-parse --show-toplevel)/${prefix}scripts/git-hooks/${hook}" "$@"\n`,
    );
    chmodSync(file, 0o755);
  }
  git('config', 'core.hooksPath', dir);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) installGitHooks(process.cwd());
