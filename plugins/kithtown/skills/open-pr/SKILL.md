---
name: open-pr
description: Use when opening a pull request in a JRVS.works repo, writing or fixing a PR title or body, stamping a change for CI's Review check, opening one from a cloud session, or when a "PR title" or "review / Review" check fails.
allowed-tools: Bash, Read
---

# Opening a PR

Every JRVS.works repo lands changes the same way: a squash-merged PR with
`test / Test`, `audit / Audit` and `review / Review` green, the three shared
checks from [alxjrvs/ci](https://github.com/alxjrvs/ci). The repo's
`AGENTS.md` wins wherever it says more (a changeset, a hold on merging).

One pull request per ask, related changes together. No stack unless the owner
asks for one.

**The repo's notes come first.** Read `docs/agents/open-pr.md` in the nearest
`docs/` at or above the files you're working on (an app in a monorepo keeps
its own, as `apps/kith/docs/`) before anything else: it holds that repo's commands, paths and rules for this
skill, and it wins wherever it differs from what follows.

The squash makes the PR **title** the commit subject and the PR **body** the
commit body, so write both for someone reading `git log` later, not for the
review.

## Before you push

1. The fast form of the repo's check command from `AGENTS.md`
   (`bun run check --fast`, unless a push hook runs it) and the tests the
   change touches. The whole suite and the browser specs are CI's job.
2. A changeset (`bun run changeset`) when a published package changed and the
   repo uses changesets.
3. One `/code-review` in Claude Code when the change is finished: `low` for a
   small change, `medium` for the rest, never higher unless the owner asks. Fix
   what it finds.
4. Stamp it: `bun review-stamp stamp pass --base origin/<base>`, where the base
   is the branch the PR merges into: `main`, unless the repo's notes say how to
   find it (a stacked PR merges into its parent). The stamp hashes each commit's changed lines, so
   any later edit needs a new review and a new stamp. It refuses merge
   commits: rebase onto the base, never merge it in. A pure `git revert` needs
   none. **Never stamp without the review.**

## Title

A conventional commit, `type(scope): description`, with the scope the repo
uses (`feat(ui):`, `fix(obs):`, `docs:`) and `!` for a breaking change. Where
the repo has a PR-title workflow, its regex is the source; read it there.

## Body

Mirror `.github/pull_request_template.md` when the repo has one, each heading
short. Otherwise:

- **Summary:** what this PR does, in a sentence or two.
- **Why:** the problem or decision; cite the issue or ADR.
- **What changed:** by area, not by file.
- **Verification:** what you ran and what you looked at.
- **Follow-ups:** what is left; ideas you did not build go here, not into the
  diff.

Never paste tokens, secrets or environment values into a body: it becomes
permanent history. In a public repo, never quote a private rules repo.

## Opening it

Push the branch, open the PR **ready for review**, not as a draft, and turn on
auto-merge (squash):

- **Locally:** `gh pr create --title ... --body-file ...`, then
  `gh pr merge <pr> --auto --squash`.
- **Cloud session:** `gh` answers REST only, so use
  `gh api repos/{owner}/{repo}/pulls -f title=... -f head=... -f base=main -F body=@body.md`,
  then `gh api -X PUT repos/{owner}/{repo}/pulls/<pr>/ccr/auto_merge -f merge_method=squash`.

Then stop: don't wait on CI. Come back only for a failed check or a conflict.
Leave auto-merge off when the owner says to hold the PR or a finding is
unfixed.

## When Review fails

`review / Review` fails a commit with no passing stamp for its exact diff:
usually a commit added or amended after stamping. Review the new commits, stamp
again, push. A commit that reached `main` without one is vouched for after a
review with `bun review-stamp vouch <sha>`.
