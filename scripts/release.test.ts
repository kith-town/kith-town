import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** `scripts/release.sh` for Duality.town, against a stand-in GitHub and sites. */
const OLD = 'a'.repeat(40)
const NEW = 'b'.repeat(40)
const REPO = 'repos/kith-town/duality-town'
const KIT = 'repos/kith-town/kith-town'
const bin = mkdtempSync(join(tmpdir(), 'release-'))
afterAll(() => rmSync(bin, { recursive: true, force: true }))

const put = (name: string, text: string) => {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${text}`)
  chmodSync(join(bin, name), 0o755)
}
// Answers from github.json by the start of the address; `--jq` is jq's. A run started by hand is the next id.
put(
  'gh',
  `shift
if [ "$1" = -X ]; then echo "$3 \${*:4}" >> "$BIN/started"; exit 0; fi
n=$(grep -c "$(cut -d/ -f3 <<< "$1")/actions/workflows/$(sed -nE 's#.*/workflows/([^/]+)/.*#\\1#p' <<< "$1")/" "$BIN/started" || true)
tag=$(grep -oE 'tag\\]=.*' "$BIN/started" | tail -1 | cut -d= -f2)
jq -r --arg tag "$tag" --arg path "$1" --argjson n "\${n:-0}" '[to_entries[] | select(.key as $k | $path | startswith($k))] | max_by(.key | length).value
  | if type == "object" and has("runs") then {workflow_runs: [{id: 999, display_title: "Look at su staging other"}, {id: (.runs + $n), display_title: "Look \\($tag)"}][(if .tagged then 0 else 1 end):]} else . end' "$BIN/github.json" > "$BIN/answer.$$"
if jq -e 'type == "string"' "$BIN/answer.$$" > /dev/null 2>&1 || [ "\${2:-}" != --jq ]; then cat "$BIN/answer.$$"; else jq -r "$3" "$BIN/answer.$$"; fi
`
)
put(
  'curl',
  'if [ -e "$BIN/moves" ] && [ -s "$BIN/started" ]; then printf \'{"commit":"%040d"}\\n\' 0; exit; fi\ncat "$BIN/site.$(sed -E \'s#https://([^/]+)/.*#\\1#\' <<< "${@: -1}")" 2> /dev/null || exit 22\n'
)
put('sleep', 'exit 0\n')

const passed = { status: 'completed', conclusion: 'success' }
const deployment = (id: number) => ({
  [`${REPO}/deployments/${id}/statuses`]: [
    { state: 'success', log_url: 'https://x/actions/runs/7/job/1' }
  ]
})

function world(over: Record<string, unknown> = {}, sites: Record<string, string> = {}) {
  writeFileSync(join(bin, 'started'), '')
  writeFileSync(
    join(bin, 'github.json'),
    JSON.stringify({
      [`${REPO}/deployments?environment=duality-town-staging&`]: [{ id: 1, sha: NEW }],
      [`${REPO}/deployments?environment=duality-discord-bot-staging&`]: [{ id: 2, sha: NEW }],
      ...deployment(1),
      ...deployment(2),
      [`${REPO}/actions/workflows/deploy.yml/runs?event=workflow_run`]: { workflow_runs: [passed] },
      [`${REPO}/actions/workflows/deploy.yml/runs?event=workflow_dispatch`]: { runs: 100 },
      [`${REPO}/actions/workflows/nightly.yml/runs`]: {
        workflow_runs: [
          { ...passed, id: 9, created_at: '2026-12-26T07:00:00Z', head_sha: NEW, run_attempt: 1 }
        ]
      },
      [`${REPO}/actions/runs`]: { ...passed, workflow_runs: [] },
      [`${REPO}/actions/runs/100/jobs`]: { jobs: [{ id: 5, name: 'site / Gate' }] },
      [`${REPO}/actions/runs/101/jobs`]: { jobs: [{ id: 6, name: 'site / Gate' }] },
      [`${REPO}/actions/jobs/5/logs`]: `##[notice]Shipping ${OLD}, which`,
      [`${REPO}/actions/jobs/6/logs`]: `##[notice]Shipping ${NEW}, which`,
      [`${REPO}/compare/`]: { status: 'identical', commits: [], files: [] },
      [`${KIT}/actions/workflows/look.yml/runs`]: { runs: 200, tagged: true },
      [`${KIT}/actions/runs`]: passed,
      [`${KIT}/actions/runs/201/jobs`]: { jobs: [{ id: 8 }] },
      [`${KIT}/actions/runs/202/jobs`]: { jobs: [{ id: 8 }] },
      [`${KIT}/actions/jobs/8/logs`]: '2026   ok   / desktop: look/home.png',
      ...over
    })
  )
  for (const host of ['duality.town', 'staging.duality.town']) {
    rmSync(join(bin, `site.${host}`), { force: true })
    if (sites[host]) writeFileSync(join(bin, `site.${host}`), sites[host])
  }
}

async function release(...args: string[]) {
  const proc = Bun.spawn(['bash', join(import.meta.dir, 'release.sh'), ...args], {
    env: { ...process.env, BIN: bin, PATH: `${bin}:${process.env.PATH}` },
    stdout: 'pipe',
    stderr: 'pipe'
  })
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  return { said: out + err, code, started: readFileSync(join(bin, 'started'), 'utf8') }
}
const answers = (commit: string) => `${JSON.stringify({ commit })}\n`

describe('scripts/release.sh', () => {
  beforeEach(() => world())

  test('reads what is live from the site, whatever GitHub says', async () => {
    world({}, { 'duality.town': answers(NEW) })
    const { said, code } = await release('status', 'duality')
    expect(said).toContain(`live ${NEW.slice(0, 7)}, staging ${NEW.slice(0, 7)} success`)
    expect(code).toBe(0)
  })

  test('reads it from the run when the site does not say, or answers a page', async () => {
    expect((await release('status', 'duality')).said).toContain(`live ${OLD.slice(0, 7)}`)
    world({}, { 'duality.town': '<!doctype html>' })
    expect((await release('status', 'duality')).said).toContain(`live ${OLD.slice(0, 7)}`)
  })

  test('ships nothing when staging runs another commit than GitHub says', async () => {
    world({}, { 'staging.duality.town': answers(OLD) })
    const { said, code, started } = await release('ship', 'duality', NEW)
    expect(said).toContain(`says it runs ${OLD}`)
    expect(code).toBe(1)
    expect(started).toBe('')
  })

  test('ships nothing when a page of staging is broken, and says which', async () => {
    world({
      [`${KIT}/actions/runs/201`]: { status: 'completed', conclusion: 'failure' },
      [`${KIT}/actions/jobs/8/logs`]: '2026   FAIL /build/ phone: threw: no'
    })
    const { said, code, started } = await release('ship', 'duality', NEW)
    expect(said).toContain('FAIL /build/ phone: threw: no')
    expect(code).toBe(1)
    expect(started).not.toContain('duality-town/actions')
  })

  test('looks at staging, ships, then looks at the live site', async () => {
    world({}, { 'duality.town': answers(NEW), 'staging.duality.town': answers(NEW) })
    const { said, code, started } = await release('ship', 'duality', NEW)
    expect(said).toContain(`Live: ${NEW}`)
    expect(code).toBe(0)
    expect(
      started
        .trim()
        .split('\n')
        .map(line => line.split(' ')[0])
    ).toEqual([
      `${KIT}/actions/workflows/look.yml/dispatches`,
      `${REPO}/actions/workflows/deploy.yml/dispatches`,
      `${KIT}/actions/workflows/look.yml/dispatches`
    ])
    expect(started).toContain(`inputs[where]=production -f inputs[commit]=${NEW}`)
  })

  test('ships nothing when staging moves on during the look', async () => {
    // Its deploy is going by the time the look is over.
    writeFileSync(join(bin, 'moves'), '')
    const { said, code, started } = await release('ship', 'duality', NEW)
    rmSync(join(bin, 'moves'))
    expect(said).toContain('Staging moved on')
    expect(code).toBe(1)
    expect(started).not.toContain('duality-town/actions')
  })

  test('is not done while the site still says the old commit', async () => {
    world({}, { 'duality.town': answers(OLD) })
    const { said, code } = await release('ship', 'duality', NEW)
    expect(said).toContain(`shipped '${OLD}'`)
    expect(code).toBe(1)
  })
})
