#!/usr/bin/env bash
# Production releases for Kith.town, Duality.town and SalvageUnion.io. How a release goes: docs/RELEASING.md.
#   scripts/release.sh status [site]       what is live, what waits, what staging runs
#   scripts/release.sh staged <site> <sha> wait until staging runs that commit
#   scripts/release.sh ship <site> <sha>   ship what staging runs, which must be that commit, unless the site's nightly is red
# Sites: kith, duality, su. Only `ship` changes anything. Uses `gh api` alone, so it runs in a cloud thread.
set -euo pipefail

site() {
  case $1 in
    kith) repo=kith-town/kith-town workflow=deploy-kith.yml staging=kith-staging bot= nightly= ;;
    duality) repo=kith-town/duality-town workflow=deploy.yml staging=duality-town-staging bot=duality-discord-bot-staging nightly=nightly.yml ;;
    su) repo=kith-town/salvageunion-io workflow=deploy.yml staging=su-srd-staging bot=su-discord-bot-staging nightly=e2e-nightly.yml ;;
    *) echo "No site '$1': use kith, duality or su" >&2; exit 2 ;;
  esac
}

# An environment's newest deployment: "<sha> <state> <id of the run that made it>".
deployed() {
  local id sha
  read -r id sha <<< "$(gh api "repos/$repo/deployments?environment=$1&per_page=1" --jq '.[0] | "\(.id) \(.sha)"')"
  echo "$sha $(gh api "repos/$repo/deployments/$id/statuses" --jq '.[0] | "\(.state) \(.log_url | capture("/runs/(?<id>[0-9]+)").id)"')"
}

# What staging last tried to deploy, and how that went: "<sha> success" only when nothing is still
# deploying and the bot, which deploys after its site, went through too: production ships both.
staged() {
  local sha state run now going bot_sha bot_state
  read -r sha state run <<< "$(deployed "$staging")"
  now="$sha $state"
  going=$(gh api "repos/$repo/actions/workflows/$workflow/runs?event=workflow_run&per_page=10" \
    --jq '[.workflow_runs[] | select(.status != "completed")] | length')
  [ "$going" = 0 ] || now="$now, still deploying"
  if [ -n "$bot" ]; then
    # A run can fail before its bot has a deployment to read, so the run that deployed the site has to have passed.
    [ "$(gh api "repos/$repo/actions/runs/$run" --jq .conclusion)" = success ] || now="$now, run $run didn't pass"
    read -r bot_sha bot_state _ <<< "$(deployed "$bot")"
    [ "$bot_state" = success ] || now="$now, its bot $bot_sha $bot_state"
  fi
  echo "$now"
}

# How the site's newest finished nightly on main went: "green …", "red …" or "none" for a site without one.
# Given the commit to ship, a green nightly counts only if that commit has everything the nightly tested:
# otherwise the fix that turned it green may not be on staging yet.
# One being re-run reads "running again": what it showed before no longer counts, nor does the run before it.
# A cancelled run is red, since that is how a timeout ends. A run where only production-smoke failed is
# green: that job reads the live site, which the release may be what fixes.
nightly() {
  local id conclusion day tested broke has
  [ -n "$nightly" ] || { echo none; return; }
  read -r id conclusion day tested <<< "$(gh api "repos/$repo/actions/workflows/$nightly/runs?branch=main&per_page=10" \
    --jq '[.workflow_runs[] | select(.status == "completed" or .run_attempt > 1)][0] | "\(.id) \(.conclusion) \(.created_at[:10]) \(.head_sha)"')"
  [ -n "$id" ] || { echo "unknown, GitHub didn't answer"; return; }
  [ "$conclusion" != null ] || { echo "running again: https://github.com/$repo/actions/runs/$id"; return; }
  if [ -n "${1:-}" ]; then
    has=$(gh api "repos/$repo/compare/$tested...$1" --jq .status) || has=unknown
    [[ $has == ahead || $has == identical ]] ||
      { echo "for ${tested:0:7}, which $1 doesn't contain: wait for staging to run it"; return; }
  fi
  [ "$conclusion" != success ] || { echo "green $day"; return; }
  broke=$(gh api "repos/$repo/actions/runs/$id/jobs?per_page=100" \
    --jq '[.jobs[] | select(.conclusion | IN("success", "skipped") | not) | .name] | join(", ")') || broke=
  [ "$broke" != production-smoke ] || { echo "green $day, except production-smoke, which reads the live site"; return; }
  echo "red $day (${broke:-$conclusion}): https://github.com/$repo/actions/runs/$id"
}

# The newest production run, or the newest one that passed when given "&status=success".
last_run() {
  gh api "repos/$repo/actions/workflows/$workflow/runs?event=workflow_dispatch&per_page=1${1:-}" --jq '.workflow_runs[0].id'
}

# The commit a production run shipped. GitHub labels the run with main's head, which can be newer,
# so this reads the Gate job's "Shipping <sha>" notice.
shipped() {
  local job
  for job in $(gh api "repos/$repo/actions/runs/$1/jobs?per_page=100" --jq '.jobs[] | select(.name | test("Gate")) | .id'); do
    gh api "repos/$repo/actions/jobs/$job/logs" | grep -oE '\]Shipping [0-9a-f]{7,40}' | grep -oE '[0-9a-f]{7,40}$' || true
  done | head -1
}

status() {
  site "$1"
  local live now passed newest
  passed=$(last_run '&status=success')
  newest=$(last_run)
  live=$(shipped "$passed")
  [ -n "$live" ] || { echo "$1: can't read what the last production run shipped" >&2; exit 1; }
  now=$(staged)
  echo "=== $1: live ${live:0:7}, staging ${now:0:7} ${now#* }"
  echo "Nightly: $(nightly)"
  # It may have shipped the site and failed on its bot, so the live commit can be newer.
  [ "$newest" = "$passed" ] || echo "WARNING: the newest production run didn't pass, so what is live is unsure:" \
    "https://github.com/$repo/actions/runs/$newest"
  echo "Merged since, oldest first (* = on staging):"
  local on_staging
  on_staging=$(gh api "repos/$repo/compare/$live...${now%% *}" --jq '.commits[].sha')
  gh api "repos/$repo/compare/$live...main" --jq '.commits[] | "\(.sha) \(.commit.message | split("\n")[0])"' |
    while read -r sha title; do
      if grep -q "$sha" <<< "$on_staging"; then echo "  * ${sha:0:7} $title"; else echo "    ${sha:0:7} $title"; fi
    done
  echo "Migrations and Cloudflare config to read:"
  gh api "repos/$repo/compare/$live...main" --jq '.files[].filename | select(test("\\.sql$|cloudflare\\.config|wrangler")) | "  " + .'
  [ "$(gh api "repos/$repo/compare/$live...main" --jq '.files | length')" -lt 300 ] ||
    echo "  (GitHub lists 300 files at most: use git diff --name-only for the rest)"
  echo "Runs on main that are going or failed:"
  gh api "repos/$repo/actions/runs?branch=main&per_page=15" --jq '.workflow_runs[]
    | select(.status != "completed" or (.conclusion | IN("success", "skipped") | not))
    | "  \(.name) \(.head_sha[:7]) \(.status) \(.conclusion // "")"'
}

wait_staged() {
  local now=
  for _ in $(seq 38); do
    now=$(staged)
    [[ $now == "$1"*" success" ]] && { echo "Staging runs $1"; return; }
    sleep 15
  done
  echo "Staging has $now, not $1. If its CI is green and over, the site skipped it" >&2
  exit 1
}

ship() {
  local now before run state sent night
  now=$(staged)
  [[ $now == "$1"*" success" ]] || { echo "Staging has $now, not $1: nothing shipped" >&2; exit 1; }
  night=$(nightly "$1")
  [[ $night == green* || $night == none ]] || {
    echo "The nightly is $night" >&2
    echo "Nothing shipped. If it is red, fix it on main, then run the nightly again: gh api -X POST repos/$repo/actions/workflows/$nightly/dispatches -f ref=main" >&2
    exit 1
  }
  before=$(last_run)
  gh api -X POST "repos/$repo/actions/workflows/$workflow/dispatches" -f ref=main
  run=$before
  for _ in $(seq 20); do
    [ "$run" != "$before" ] && break
    sleep 3
    run=$(last_run) || run=$before
  done
  [ "$run" != "$before" ] || { echo "The run never appeared: look at https://github.com/$repo/actions" >&2; exit 1; }
  echo "https://github.com/$repo/actions/runs/$run"
  for _ in $(seq 36); do
    state=$(gh api "repos/$repo/actions/runs/$run" --jq '"\(.status) \(.conclusion)"') || state="unknown, GitHub didn't answer"
    [[ $state == completed* ]] && break
    sleep 15
  done
  [ "$state" = "completed success" ] || { echo "The run is: $state" >&2; exit 1; }
  sent=$(shipped "$run")
  [[ -n $sent && $sent == "$1"* ]] || { echo "It passed, but shipped '${sent:-unknown}', not $1" >&2; exit 1; }
  echo "Live: $1"
}

sha() {
  [[ ${1:-} =~ ^[0-9a-f]{7,40}$ ]] || { echo "Give the commit, 7 characters or more" >&2; exit 2; }
}

case ${1:-} in
  status) for s in ${2:-kith duality su}; do status "$s"; done ;;
  staged) site "${2:-}"; sha "${3:-}"; wait_staged "$3" ;;
  ship) site "${2:-}"; sha "${3:-}"; ship "$3" ;;
  *) sed -n '2,6s/^# \{0,1\}//p' "$0"; exit 2 ;;
esac
