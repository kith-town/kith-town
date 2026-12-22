---
name: site-ops
description: Use when setting up, checking or rotating a JRVS.works site Worker's secrets or Discord sign-in (sites on @kithtown/worker), when sign-in answers 503, when a service binding or bot answers `unavailable`, or when checking a deployed site without signing in.
allowed-tools: Bash, Read
---

# Site operations

Failures on this path are **silent and misattributed**: a missing secret or
binding reads as an outage rather than a config gap. The commands are easy; the
traps are not. A repo's runbook (`docs/runbook.md`, `docs/ops/`) has
more specifics.

**The repo's notes come first.** Read `docs/agents/site-ops.md` in the nearest
`docs/` at or above the files you're working on (an app in a monorepo keeps
its own, as `apps/kith/docs/`) before anything else: it holds that repo's commands, paths and rules for this
skill, and it wins wherever it differs from what follows.

## Secrets never touch argv or stdout

- Secrets live in 1Password, vault **Kith**, as
  `op://Kith/<product>-<item>` (`kith-*`, `susrd-*`, `duality-*`,
  `vellum-*`). CI reads them from the `kith-town-ci` 1Password Environment.
  Never put one in the repo, a PR, an issue or a log.
- **Pipe a secret in on stdin; never pass it as an argument**: a failing
  command can echo its whole command line.
  `op read op://Kith/<item>/<field> | perl -0pe 's/^\s+|\s+$//g' | bunx cf workers secrets update NAME --worker <worker> --type secret_text`
- **Check presence by name, never by value**: `bunx cf workers secrets list
  --worker <worker>` prints names only.
- **Sign in to `cf` first**: `bunx cf auth login`, or `CLOUDFLARE_API_TOKEN`; it
  doesn't use wrangler's sign-in. Check with `bunx cf auth whoami` before
  rotating anything.
- **`cf` keeps stray spaces and line ends in a secret**, which wrangler trimmed:
  hence the `perl`, which trims only the ends (a PEM key needs its inner spaces).
- **`cf` acts on production unless told `--local`**, and takes a Worker by
  `--worker` and a D1 database by its id, never from the wrangler config.

## Discord sign-in (`@kithtown/worker/auth`)

Two Worker secrets:

```bash
bunx cf workers secrets update DISCORD_CLIENT_ID --worker <worker> --type secret_text      # on stdin
bunx cf workers secrets update DISCORD_CLIENT_SECRET --worker <worker> --type secret_text  # on stdin
```

The Discord application lists `<origin>/auth/callback` as a redirect for every
origin that signs in. Without the pair, `/auth/sign-in` answers 503. Scope is
`identify` only; never ask for `guilds`.

**Rotating the client secret:** resetting it in the Discord portal invalidates
the old one at once, so have the `secrets update` ready and run it straight after.
Check the copied value's length before writing: refusing beats writing garbage
into production auth.

## Service bindings

A site and its bot reach each other by service binding, with no shared secret.
The callee ships its entrypoint before the caller's binding deploys, or the
caller's deploy fails on a missing entrypoint. A binding that is missing at
runtime answers `unavailable`, which looks like an outage.

## Verify without signing in

```bash
curl -s -D - -o /dev/null https://<site>/auth/sign-in | grep -iE '^(HTTP|location)'
curl -s -o /dev/null -w '%{http_code}\n' https://<site>/auth/session
curl -s https://<site>/api/info.json
```

A **302** to `discord.com/oauth2/authorize` with this origin's
`/auth/callback` means the Discord pair is set; **503** means it is not. The
session endpoint answers **401** signed out. `/api/info.json` names the
deployed version and compat contract. Only a real sign-in proves the whole
round trip.

## Ask first

Deploys, `cf workers secrets update`, D1 writes without `--local`, deletes
and rollbacks change production: confirm with the owner before running them
unless they asked for that exact step.

## Report

Which Worker you touched, which secrets you set (**names only, never
values**), and the literal status each probe returned. "Sign-in works" without
the probe output is not a verification.
