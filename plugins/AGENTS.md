# plugins/

The Claude Code plugins this repo publishes. The root `.claude-plugin/marketplace.json` lists them; today that is one, [`kithtown/`](./kithtown), the shared agent layer every JRVS.works repo enables (the unification plan's kit/agent). It is not an npm package and has no changeset.

- `kithtown/README.md` is what someone enabling the plugin reads. Maintainer notes live here, outside the plugin folder: a `CLAUDE.md` inside a plugin is not loaded and `claude plugin validate` warns on it.
- Everything in it is generic. A rule, path or script that belongs to one repo stays in that repo: its `AGENTS.md`, or `docs/agents/<name>.md` for one agent or skill (in the nearest `docs/`, so an app in a monorepo keeps its own), which each agent and skill reads first. A repo never keeps its own copy of a plugin agent or skill: two with one name both load and disagree. Never put game text or anything from a private rules repo here: this repo is public.
- `kithtown/.claude-plugin/plugin.json` sets `version`, and Claude Code keeps installed users on it until it changes, so every change under `kithtown/` bumps it (patch for fixes and wording, minor for a new agent, skill or hook). Keep the marketplace's `metadata.version` in step.
- Hooks are bash, source `hooks/lib.sh`, never fail a session (SessionStart exits 0), and stand aside when the repo has `.claude/hooks/<same-name>.sh` or `KITHTOWN_HOOKS_OFF` names them. Exit 2 is how a hook blocks an edit or reports a failure to the model.
- `kithtown/base-settings.json` is the baseline each repo's `.claude/settings.json` carries (the frozen `packages/create-kithtown` keeps the one it had). A change to it is a change to every repo: open the matching PRs.
- `bun run test:plugin` (in `bun run check`) runs `scripts/plugin.test.ts` (kept outside the plugin folder so it never ships to people who install it): the manifests, every agent's and skill's front matter, and the hooks against throwaway repos. `claude plugin validate plugins/kithtown` checks the plugin as Claude Code loads it; run it locally when you change a manifest or `hooks.json`.
- Try the working tree without installing: `claude --plugin-dir plugins/kithtown`.
- This repo enables its own plugin in `.claude/settings.json` (the baseline, with the typecheck hook off: the packages' typecheck reads `dist/`, so it needs `bun run build` first).
