# Stacking Kith PRs

Kith's specifics for the kithtown plugin's `stack` skill. The skill reads this
page first and lets it win where they differ. Only when Jrvs asks for a stack: the
normal change is one pull request.

## Branches and plans

- **Branch** `p<phase>/<n>-<slug>` (`p1/3-outbox`): `scripts/stack.ts` sorts on
  the ordinal. A phase's slicing is planned in `docs/PHASE-<n>-STACK.md`; when
  reality diverges, edit that file in the PR that diverged. Once the phase has
  landed, delete its plan: git keeps it.
- One PR never spans two issues. Its body starts `Stacked on #<pr>` and says
  `Part of #<issue>`; only the last PR of an issue says `Closes #`.
- A branch that forks off a lower one (rather than the one just below) is
  recorded when you cut it: `bun run stack -- base p1/8-gcal p1/3-outbox`. A
  fork the tool doesn't know about is one the next restack flattens.

## Mechanics

`scripts/stack.ts`, via `bun run stack --`:

```sh
bun run stack -- status p1 --prs      # chain order, drift, remote and PR state (needs gh)
bun run stack -- restack p1           # print the rebase plan
bun run stack -- restack p1 --apply   # run it in order
bun run stack -- push p1 --apply      # force-with-lease the whole stack
bun run stack -- base p1/8-gcal p1/3-outbox   # this one forks off that one
```

`status` says `NEEDS RESTACK` when a branch no longer sits on its parent's head.
After the bottom PR squash-merges, delete its branch (it rebases to 0 commits).

## Review gate additions

Check the diff against the invariants in Kith's `AGENTS.md` by name. The ones a
stack most often breaks:

- no `PATCH /channels/:id/messages/:id`; the only rewrite is `UPDATE_MESSAGE`
  (type 7) answering a click from that message
- nothing reads state back out of a Discord message
- every `custom_id` minted and parsed via `src/discord/custom-id.ts`; an unknown
  id degrades to the retired-post response
- no schema beyond what the phase reads
- writes go to the Kith calendar only

## What does not become a PR

Ops issues (a phase gate, an id capture) are done in the world, not in the repo,
and are closed with what happened. The stack ends at the last code PR.
