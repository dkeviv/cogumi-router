---
name: deliver
description: Take finished Router work from a branch to merged, released, installed and cleaned up. Use when asked to deliver or finish the work, or for two or more of review, PR, merge on green, release, install and cleanup together. NOT for writing the change, and NOT for one step alone, such as only a commit or only a review.
---

# Deliver

Do the steps the request names, in this order. A merge, a tag push and a release each need the person's yes; a request that names the step is that yes.

1. **Review.** Run the `revmux` skill with codex and fix real findings until a round brings none worth a fix. Skip it for docs-only changes.
2. **Live check.** Run the `live-check` skill when `hooks/`, `lib/ui/` or a route changed.
3. **Pull request.** Commit, push, `gh pr create`. The hooks and CI run every check, so do not run them by hand first.
4. **Merge.** `gh pr merge <n> --auto --merge`: GitHub merges when CI is green. Watch with `gh pr checks <n> --watch` in the background. Read a failed check before you push again.
5. **Release.** Use the next minor version for a feature and the next patch for a fix. In a `release/X.Y.Z` worktree from `origin/main`, run `npm run release -- prepare X.Y.Z` and deliver that PR with steps 3 and 4. Then run `tag`, `wait` and `install` with the same version. Each prints what comes next.
6. **Clean up.** Remove the merged worktrees and branches, and stop every session you opened.

End with the PR and release links, the installed version, and any step that was skipped and why.
