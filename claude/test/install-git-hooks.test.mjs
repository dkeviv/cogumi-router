import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { HOOKS, installGitHooks } from '../scripts/install-git-hooks.mjs';

const ROOT = new URL('../', import.meta.url);

// Pre-push runs this file, and a git hook exports GIT_DIR, which beats `git -C`: the temporary repository's
// `git init` and `core.hooksPath` would then go to the repository being pushed and mark it bare.
for (const name of execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).split('\n'))
  if (name) delete process.env[name];

test('setup installs the hooks with the install script, not by pointing git at the tracked hooks directory', () => {
  const { setup } = JSON.parse(readFileSync(new URL('package.json', ROOT), 'utf8')).scripts;
  assert.doesNotMatch(setup, /core\.hooksPath/);
  assert.match(setup, /node scripts\/install-git-hooks\.mjs/);
});

test('every tracked git hook has a shim, so a hook added to scripts/git-hooks is installed too', () => {
  assert.deepEqual(readdirSync(new URL('scripts/git-hooks/', ROOT)).sort(), [...HOOKS].sort());
});

test('the hooks git runs are shims in the git directory that run only their own tracked hook', () => {
  const repo = mkdtempSync(join(tmpdir(), 'router-hooks-'));
  try {
    execFileSync('git', ['init', '-q', repo]);
    installGitHooks(repo);
    const hooksPath = execFileSync('git', ['-C', repo, 'config', 'core.hooksPath'], { encoding: 'utf8' }).trim();
    assert.equal(hooksPath, join(repo, '.git', 'router-hooks'));
    // A branch that adds scripts/git-hooks/post-checkout adds nothing git runs.
    assert.deepEqual(readdirSync(hooksPath).sort(), [...HOOKS].sort());
    for (const hook of HOOKS) {
      const file = join(hooksPath, hook);
      assert.equal(statSync(file).mode & 0o111, 0o111, hook);
      assert.match(readFileSync(file, 'utf8'), new RegExp(`/scripts/git-hooks/${hook}" "\\$@"\\n$`), hook);
    }
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
