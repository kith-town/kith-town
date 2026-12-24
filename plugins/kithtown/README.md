# The Kith Framework agent plugin

The shared Claude Code layer for JRVS.works repos (SalvageUnion.io, Duality Town, scoundrel.town, Kith, Vellum, jrvs.works, the Kith Framework, RANDSUM). Each repo enables it and keeps its own skills, agents and hooks beside it.

## What you get

| Kind | Name | What it does |
| --- | --- | --- |
| Subagent | `rules-lookup` | Finds what a game's private rules text says, with book and page, through the site's `bun run rules:find` |
| Subagent | `gate-fixer` | Turns the repo's red check green by fixing code, never the check |
| Subagent | `design-reviewer` | Screenshots a page and reviews it against the repo's written design rules and the `--st-*` role contract |
| Skill | `open-pr` | Title, body, the review stamp (`bun review-stamp stamp pass`) and opening the PR, locally or from a cloud session |
| Skill | `stack` | When the owner asks for a stack: slicing dependent work into small reviewed PRs, and restacking after a merge |
| Skill | `site-ops` | Worker secrets through 1Password on stdin, Discord sign-in, service bindings, and probes that verify a site without signing in |
| Hook | `session-start` | Installs dependencies with a frozen lockfile when `node_modules` is missing or `bun.lock` changed; installs the pinned Bun (and the 1Password CLI when `OP_SERVICE_ACCOUNT_TOKEN` is set) when the repo records its sha256 in `.claude/pins`, else notes a Bun mismatch |
| Hook | `session-status` | Prints the branch, how far it is ahead of and behind its base (the PR's, the upstream or `main`), its open PR and the nightly workflow's last result |
| Hook | `guard-generated` | Blocks hand edits to lockfiles, `node_modules`, `dist`, `*.generated.*` and other generated files |
| Hook | `typecheck` | Runs the repo's `bun run typecheck` after a TypeScript edit and reports failures (turn it off where typecheck needs a build first) |

## Enable it in a repo

For yourself, in any repo:

```
/plugin install kithtown --marketplace kith-town/kith-town
```

On a Claude Code older than 2.1.275: `/plugin marketplace add kith-town/kith-town`, then `/plugin install kithtown@kithtown`.

For everyone working in a repo, add to the repo's `.claude/settings.json`:

```json
{
  "extraKnownMarketplaces": {
    "kithtown": { "source": { "source": "github", "repo": "kith-town/kith-town" } }
  },
  "enabledPlugins": { "kithtown@kithtown": true }
}
```

[`base-settings.json`](base-settings.json) is the full baseline: those two keys plus the shared permissions (allow Bun, git and gh; ask before deploys, publish scripts, secrets, deletes, discarding changes, pushing to main, force-with-lease, repo settings and PATCH or PUT calls; deny npm, yarn, pnpm, `bun publish` and force pushes). Copy what the repo lacks.

## Tune it per repo

- **Repo notes, not copies.** Put a repo's commands, paths and rules for one agent or skill in `docs/agents/<name>.md` (for example `docs/agents/site-ops.md`); each agent and skill reads the nearest one first and lets it win. Never keep a local copy of a plugin agent or skill under the same name: both load and disagree.
- **A repo's own hook wins.** Each hook stands aside when the repo has `.claude/hooks/<same-name>.sh`.
- **Turn hooks off** with `KITHTOWN_HOOKS_OFF` in the repo's settings `env` (`"typecheck"`, `"typecheck guard-generated"` or `"all"`).
- **Pinned binaries:** `.claude/pins` holds one `<artifact> <sha256>` per line: `bun-<version>-<linux|darwin>-<x64|aarch64>` (Bun's release zip, from its `SHASUMS256.txt`) and `op-<version>-<amd64|arm64>` (the 1Password CLI's Linux zip). Only a recorded build is ever fetched, and only when its hash matches.
- **Multi-repo cloud sessions:** when the project folder holds checkouts instead of being one (a cloud session's `/home/user`; elsewhere only with `KITHTOWN_FAN_OUT=1`), `session-start` and `session-status` run for each checkout with a `package.json`, labelled with its folder name (installs one checkout at a time; later shells get a pinned Bun only when every checkout wants the same version), and each honours its own settings' `KITHTOWN_HOOKS_OFF`. A checkout with its own `.claude/hooks/<same name>.sh` is skipped with a note (the plugin stands aside for it, and Claude Code, having loaded only the parent's settings, does not run it).
- **Status:** `KITHTOWN_BASE` sets the base by hand; `KITHTOWN_NIGHTLY` names the nightly workflow file (default `e2e-nightly.yml` when the repo has it).
- **More generated files:** list shell patterns in `.claude/generated-paths`, one per line, matched against `/<path in the repo>` (`*` crosses `/`); a leading `!` exempts a path the defaults would block.

## What it runs and sends

The hooks run `bun`, `git`, `gh`, `jq` (or Bun when jq is missing) and `sha256sum` on your machine, in the repo. Their network calls: `bun install` fetches packages from the registry the repo configures; `session-status` runs `git fetch` on origin and reads the branch's PR and the nightly's last run through `gh api`; `session-start` downloads Bun from its GitHub releases and the 1Password CLI from `cache.agilebits.com` only when the repo pins them in `.claude/pins`. Nothing is sent anywhere else.

MIT.
