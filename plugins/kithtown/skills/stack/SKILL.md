---
name: stack
description: Use only when the owner asks for a stack of pull requests, or one is already open - how to slice dependent work into small reviewed PRs, the branch and base convention, the review gate each PR passes, and how to restack the rest once the bottom one merges. Otherwise one ask is one pull request (open-pr).
---

# Stacked, reviewed PRs

**One ask is one pull request**, however many parts it has: use `open-pr`. Cut a
stack only when the owner asks for one. Then each PR is based on the one before
it, every one open and reviewable now, landing bottom-first.

**The repo's notes come first.** Read `docs/agents/stack.md` in the nearest
`docs/` at or above the files you're working on (an app in a monorepo keeps
its own, as `apps/kith/docs/`) before anything else: it holds that repo's commands, paths and rules for this
skill, and it wins wherever it differs from what follows.

The repo's own tooling wins: when its `AGENTS.md` names a stack tool (`gh
stack`, a `stack` script), use that. What follows is the convention under any
of them, and the manual path for a repo with none.

## The convention

- **Branch** names carry the order: `<stack>/<n>-<slug>`, such as
  `p1/3-outbox`.
- **Base** is the previous branch in the stack; the bottom PR's base is
  `main`. Set it when you open the PR: a stacked PR opened against `main` shows
  the whole stack as its diff and cannot be reviewed.
- **One PR is one reviewable idea.** Under about 400 changed lines, tests
  included; over that it is two PRs.
- **Every PR is green on its own**, with the tests for its slice in it. A PR
  that only goes green once the one above it lands is mis-sliced.
- **First line of the body names the base:** `Stacked on #<pr>`.
- **Ready for review**, never a draft. Auto-merge goes on the bottom PR only.

## The review gate

No PR lands until all hold:

- The repo's fast checks and the tests it touches locally, and Test, Audit and
  Review green on the PR.
- One `/code-review` on the branch (`low` or `medium`), its findings fixed or answered, then the
  branch's own commits stamped against its parent:
  `git fetch` then `bun review-stamp stamp pass --base origin/<parent branch>`. A restack that only
  moves lines keeps the stamp; any edit needs a new review.
- The invariants in the repo's `AGENTS.md`, checked against this diff by name,
  not "looks fine".

## Landing, then restacking

Merge **only the bottom PR**, squash. GitHub retargets the child onto `main`.
Then replay the rest onto the new `main` with the repo's tool, or by hand, one
branch at a time, bottom-up:

```sh
git fetch origin
git rebase --onto origin/main <old parent tip> <child branch>
git push --force-with-lease origin <child branch>
```

Then re-read the child PR's diff on GitHub: a squash plus a restack can
silently duplicate or drop a change, and the diff is the only proof it did not.

- Restack **only your own stack branches**. Never rebase a branch someone else
  has checked out, and never rebase to tidy a PR mid-review: push new commits
  instead, and the squash cleans up at the end.
- A conflict stops the restack on that branch. Resolve, continue, carry on up.
- Never merge upward to unblock yourself while the bottom PR waits on review.
