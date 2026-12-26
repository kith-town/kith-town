import type { Env } from '../env.ts'
import { tellKithOnce } from './tell-admin.ts'

/**
 * Says so in #alerts when last night's copy of the three sites' databases isn't
 * there, or didn't restore (.github/workflows/copy-databases.yml at the repo root writes both down). Asked from here so a run that never started is noticed too.
 */
export async function tellMissingCopy(env: Env, now: Date): Promise<void> {
  if (!env.DB_COPIES) return
  const day = now.toISOString().slice(0, 10)
  const { objects } = await env.DB_COPIES.list({ prefix: day })
  // A second run that day has a folder of its own: the newest is the one to go by.
  const newest = objects
    .map(object => object.key.split('/')[0])
    .sort()
    .at(-1)
  const files = objects.map(object => object.key).filter(key => key.startsWith(`${newest}/`))
  const copied = files.includes(`${newest}/manifest.json`)
  if (copied && files.some(key => key.includes('/restored-'))) return
  await tellKithOnce(env, {
    targetId: 'alert:copies',
    label: `copies-missing:${day}`,
    payload: {
      content: `Last night’s copy of the three sites’ databases ${copied ? 'didn’t restore when it was tried' : 'is missing'}. See why, and run it again: https://github.com/kith-town/kith-town/actions/workflows/copy-databases.yml`,
      components: [],
      allowed_mentions: { parse: [], roles: [] }
    }
  })
}
