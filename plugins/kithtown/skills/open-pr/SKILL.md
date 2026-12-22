---
name: open-pr
description: Use when opening a pull request in a JRVS.works repo, writing or fixing a PR title or body, stamping a change for CI's Review check, opening one from a cloud session, or when a "PR title" or "review / Review" check fails.
allowed-tools: Bash, Read
---

# Opening a PR

Every JRVS.works repo lands changes the same way: a squash-merged PR with
`test / Test`, `audit / Audit` and `review / Review` green, the three shared
checks from [alxjrvs/ci](https://github.com/alxjrvs/ci). The repo's
`AGENTS.md` wins wherever it says more (a version bump, a changeset, a stack).

**The repo's notes come first.** Read `docs/agents/open-pr.md` in the nearest
`docs/` at or above the files you're working on (an app in a monorepo keeps
its own, as `apps/kith/docs/`) before anything else: it holds that repo's commands, paths and rules for this
skill, and it wins wherever it differs from what follows.

The squash makes the PR **title** the commit subject and the PR **body** the
commit body, so write both for someone reading `git log` later, not for the
review.

## Before you push

1. The repo's check command from `AGENTS.md` (`bun run check`, or the fast
   form plus the suites you touched).
2. A changeset (`bun run changeset`) when a published package changed and the
   repo uses changesets.
3. `/code-review` in Claude Code, fixing findings until it passes.
4. Stamp it: `bun review-stamp stamp pass --base origin/<base>`, where the base
   is the branch the PR merges into: `main`, unless the repo's notes say how to
   find it (a stacked PR merges into its parent). The stamp hashes each commit's changed lines, so
   any later edit needs a new review and a new stamp. A pure `git revert` needs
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

Push the branch, then open the PR as a **draft**:

- **Locally:** `gh pr create --draft --title ... --body-file ...`.
- **Cloud session:** `gh` answers REST only, so use
  `gh api repos/{owner}/{repo}/pulls -f title=... -f head=... -f base=main -F draft=true -F body=@body.md`.

Mark it ready once CI is green. Merge with squash only, once all three checks
pass.

## When Review fails

`review / Review` fails a commit with no passing stamp for its exact diff:
usually a commit added or amended after stamping. Review the new commits, stamp
again, push. A commit that reached `main` without one is vouched for after a
review with `bun review-stamp vouch <sha>`.
