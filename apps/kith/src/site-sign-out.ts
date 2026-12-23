/**
 * A new password on Kith, or an attached sign-in taken off, signs the person out
 * of the game sites too (`KithSite.signedOut`): each keeps sign-ins of its own,
 * so whoever had got in would stay in there. Told at once; a site away, or not
 * taking this yet, is asked again by a job until it has.
 */
import type { KithPersonInput } from '@kithtown/worker/kith'
import { personOfAccount } from './console/session.ts'
import type { Env } from './env.ts'
import type { ArmedJob } from './jobs/arm.ts'
import { NotYet } from './jobs/not-yet.ts'
import { siteNamesOf } from './site-names.ts'
import { SITE_IDS, SITES, type Site, withTimeout } from './sites.ts'

export const SIGN_OUT_JOB = 'site.signed-out'

/** `told`: it has ended what was open then, and only a sign-in halfway through is left. */
export type SignOutAsk = {
  site: Site
  accountId: string
  at: number
  told?: 1
  /** What Kith called them to the site before a sign-in came off, when that is what happened. */
  names?: KithPersonInput
}

/** Each its own by when, as arming one again keeps what it carried. */
const signOutJob = (payload: SignOutAsk): ArmedJob => ({
  id: `${SIGN_OUT_JOB}:${payload.site}:${payload.accountId}:${payload.at}`,
  kind: SIGN_OUT_JOB,
  payload,
  runAt: Math.floor(Date.now() / 1000) + 60
})

/** What each site is to be told: `names` where Kith won't be able to say them after. */
export const signOutAsks = (accountId: string, at: number, names?: KithPersonInput): SignOutAsk[] =>
  SITE_IDS.map(site => ({ site, accountId, at, ...(names && { names }) }))

/** The job each is asked again by, for the batch of what signs them out. */
export const armSignOuts = (env: Env, asks: SignOutAsk[]): D1PreparedStatement[] =>
  asks.map(signOutJob).map(job =>
    env.DB.prepare(
      `INSERT INTO jobs (id, kind, payload, idempotency_key, run_at) VALUES (?1, ?2, ?3, ?1, ?4)
       ON CONFLICT DO NOTHING`
    ).bind(job.id, job.kind, JSON.stringify(job.payload), job.runAt)
  )

/** Told now; its job asks again in a minute, for a sign-in that was halfway through. */
export async function tellSignOuts(env: Env, asks: SignOutAsk[]): Promise<void> {
  await Promise.all(
    asks.map(async ask => {
      if (await tell(env, ask))
        await env.DB.prepare(
          "UPDATE jobs SET payload = json_set(payload, '$.told', 1) WHERE id = ?"
        )
          .bind(signOutJob(ask).id)
          .run()
    })
  )
}

/** Both, for a password that has changed already: told even if the jobs can't be armed. */
export async function signOutOfSites(env: Env, accountId: string, at: number): Promise<void> {
  const asks = signOutAsks(accountId, at)
  const armed = await env.DB.batch(armSignOuts(env, asks)).then(
    () => undefined,
    (error: unknown) => ({ error })
  )
  await tellSignOuts(env, asks)
  if (armed) throw armed.error
}

export async function signOutAgain(env: Env, payload: Record<string, unknown>): Promise<void> {
  const asked = payload as SignOutAsk
  // Within the hour the site still tells what they opened since from what was open before.
  const soon = Date.now() - asked.at < 45 * 60_000
  // Later it would end those too: not for a site that has done its part.
  if ((asked.told && !soon) || (await tell(env, asked))) {
    // A finished job's row is kept for good, and this one says whose the Discord was.
    await env.DB.prepare('DELETE FROM jobs WHERE id = ?').bind(signOutJob(asked).id).run()
    return
  }
  throw new NotYet(soon ? 300 : 3600, `${asked.site} hasn’t signed them out yet`)
}

/** Somebody's data goes: the asks stay, by the account alone, and never say their Discord. */
export async function forgetSignOutNames(
  env: Env,
  accountIds: string[],
  discordId: string | null
): Promise<void> {
  await env.DB.prepare(
    `UPDATE jobs SET payload = json_remove(payload, '$.names')
     WHERE kind = ?1 AND (
       json_extract(payload, '$.accountId') IN (SELECT value FROM json_each(?2))
       OR coalesce(json_extract(payload, '$.names.attachedDiscord'),
                   json_extract(payload, '$.names.discordId')) = ?3)`
  )
    .bind(SIGN_OUT_JOB, JSON.stringify(accountIds), discordId)
    .run()
}

async function tell(env: Env, { site, accountId, at, names }: SignOutAsk): Promise<boolean> {
  const bound = SITES[site].binding(env)
  if (!bound) return true
  try {
    const person = names ? undefined : await personOfAccount(env, accountId)
    const called = names ?? (person === undefined ? {} : await siteNamesOf(env, person))
    const answer = await withTimeout(
      // Asked for though a site may not have it yet: over a binding only the call says.
      (bound as Required<typeof bound>).signedOut({ ...called, accountId, at })
    )
    return answer?.ok === true
  } catch (error) {
    console.error(`${site} not told to sign somebody out`, error)
    return false
  }
}
