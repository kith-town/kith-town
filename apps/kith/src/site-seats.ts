/**
 * A player's seat on the game sites' campaigns linked to a Kith table: taken
 * there when they take one here, and given up there when they leave here or
 * whoever runs the table takes them off. So one invite, wherever it was
 * followed, seats them everywhere, and one goodbye is said once.
 *
 * Kith's own answer never waits on a site. A site that could not be reached is
 * asked again by a job (`SITE_SEAT_JOB`), a few times and further apart; one
 * that answered no is not, since its no is a decision made there. Every ask
 * reads the table here first, so a late one never puts back somebody who has
 * left since, nor takes away somebody who has come back.
 */
import type { PersonId } from './people.ts'
import { and, eq, lte, ne, sql } from 'drizzle-orm'
import { hasPlace } from './campaigns/claims.ts'
import { takesInvites } from './campaigns/invites.ts'
import { askedAt, seatedOnSites, siteSeatsThem, siteSeatsThemNot } from './campaigns/seat-asks.ts'
import { lastLeft } from './campaigns/seat-record.ts'
import { circleOf } from './circles/index.ts'
import { db, schema } from './db/index.ts'
import { currentPerson } from './db/users.ts'
import type { Env } from './env.ts'
import { avatarUrl } from './hub/people.ts'
import { canAct } from './hub/visibility.ts'
import { type ArmedJob, rearm } from './jobs/arm.ts'
import { PLACE_JOB, type PlaceChange } from './jobs/place.ts'
import { kithPersonOf, siteNamesOf } from './site-names.ts'
import { KITH_ID, SITES, SITE_IDS, type Site, TAKES_WITHOUT_DISCORD, withTimeout } from './sites.ts'

export const SITE_SEAT_JOB = 'site.seat'

/** The jobs about a seat at a table (`payload.campaignId`), which go with it: the next of that name may take its id. */
export const SEAT_JOBS = `kind IN ('${PLACE_JOB}', '${SITE_SEAT_JOB}')`

const DAY = 24 * 60 * 60

/**
 * How long until a site that could not be reached is asked again, each time: long
 * enough for one that does not know `unseat` yet to take the kit that has it.
 */
const AGAIN_SECONDS = [5 * 60, 60 * 60, 6 * 60 * 60, DAY, 3 * DAY, 7 * DAY, 14 * DAY]

interface SeatJob {
  campaignId: string
  userId: PersonId
  site: Site
  change: PlaceChange
  /** When it was first asked, in Unix seconds: tells one change's tries from the next one's. */
  at: number
  step: number
  /**
   * When Kith last asked the site to seat them, unanswered: that seat may have landed all
   * the same, and is Kith's to take off. They still played here then.
   */
  triedAt?: number | undefined
  /** Takes off a seat Kith asked for as they left, which the site made by then. */
  landedBy?: number | undefined
}

const againJob = (job: SeatJob): ArmedJob => ({
  // Each try its own job: one that arms itself again is marked done straight after. A
  // re-armed job keeps the payload it had, so all of it is in the id.
  id: `${SITE_SEAT_JOB}:${job.site}:${job.campaignId}:${job.userId}:${job.step}:${job.change}:${job.at}:${job.triedAt ?? job.landedBy ?? 0}`,
  kind: SITE_SEAT_JOB,
  payload: { ...job },
  runAt: Math.floor(Date.now() / 1000) + AGAIN_SECONDS[job.step - 1]!
})

/** Who `syncSites` leaves out, and what it says of the seat. */
interface Asking {
  /** The site the change came from, which already has it. */
  except?: Site | undefined
  change?: PlaceChange | undefined
}

/** {@link syncSites}, after the request's answer. */
export function syncSitesAfter(
  env: Env,
  campaignId: string,
  userId: PersonId,
  waitUntil: (work: Promise<unknown>) => void,
  asking?: Asking
): void {
  waitUntil(syncSites(env, campaignId, userId, asking))
}

/**
 * Have every linked site's campaign seat somebody, or not, as the table
 * `campaignId` does now (`playsAt`). Asked whenever their place here changes,
 * and only then: somebody a site's GM seated alone is not looked for. Never
 * throws.
 */
export async function syncSites(
  env: Env,
  campaignId: string,
  userId: PersonId,
  { except, change = 'counted' }: Asking = {}
): Promise<void> {
  if (!KITH_ID.test(campaignId)) return
  const at = Math.floor(Date.now() / 1000)
  await Promise.all(
    SITE_IDS.filter(site => site !== except && SITES[site].binding(env) !== undefined).map(site =>
      askSite(env, { campaignId, userId, site, change, at, step: 0 })
    )
  )
}

/** A site that could not be reached, asked again, as things stand by now. */
export async function askSiteAgain(env: Env, payload: Record<string, unknown>): Promise<void> {
  const job = payload as unknown as SeatJob
  if (SITES[job.site]?.binding(env) === undefined) return
  await askSite(env, { ...job, userId: await currentPerson(env, job.userId) })
}

/** Ask one site, and arm the next try if it could not be reached. Never throws. */
async function askSite(env: Env, asked: SeatJob, changes = 0): Promise<void> {
  // Its own copy, as `seatOrUnseat` notes on it when it asked for a seat.
  const job = { ...asked }
  const { campaignId, site, step } = job
  try {
    await seatOrUnseat(env, job, changes)
  } catch (error) {
    console.error(`${site} seat failed`, campaignId, error)
    // Deleted while the site was asked: nothing to keep for the next to take its id.
    if (!(await stillThere(env, job))) return
    // It may have them still. No row for somebody whose data is gone since.
    if (job.change === 'gaveUp')
      await siteSeatsThem(env, campaignId, job.userId, site).catch(() => undefined)
    if (step >= AGAIN_SECONDS.length) return
    await rearm(db(env), [againJob({ ...job, step: step + 1 })]).catch((lost: unknown) =>
      console.error(`${site} seat not asked again`, campaignId, lost)
    )
  }
}

/** The campaign a job is about, and not a later one of its id. True where Kith can't say. */
const stillThere = (env: Env, { campaignId, at }: SeatJob): Promise<boolean> =>
  db(env)
    .select({ id: schema.campaigns.id })
    .from(schema.campaigns)
    .where(and(eq(schema.campaigns.id, campaignId), lte(schema.campaigns.createdAt, at)))
    .get()
    .then(
      row => row !== undefined,
      () => true
    )

async function seatOrUnseat(env: Env, job: SeatJob, changes: number): Promise<void> {
  const { campaignId, userId, site, change } = job
  // A test table stays off the sites, as it stays off everything live.
  const campaign = await db(env)
    .select({
      kind: schema.campaigns.kind,
      staging: schema.campaigns.staging,
      state: schema.campaigns.state,
      circleId: schema.campaigns.circleId,
      offAt: schema.campaigns.offAt,
      createdAt: schema.campaigns.createdAt
    })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  // Nor is a job of a campaign since deleted one of the next to take its id.
  if (!campaign || campaign.createdAt > job.at) return
  if (!(await takesInvites(env, campaign))) return
  // Over: nobody plays from here on, though somebody who came off it still comes off the sites.
  const over = campaign.state === 'CONCLUDED' && change !== 'gaveUp'
  // So does a seat Kith asked for that may have landed since.
  if (over && job.triedAt === undefined) return
  // Hidden with its GM's account: a job of it waits until they are back (`heldBack`).
  if (campaign.offAt !== null)
    return rearm(db(env), [againJob({ ...job, step: Math.max(job.step, 1) })])
  const binding = SITES[site].binding(env)!
  // Named as each site takes them; the avatar stays under the Discord id
  // among their aliases (`provisionInput`).
  const names = await siteNamesOf(env, userId, TAKES_WITHOUT_DISCORD.has(site))
  // Only on a campaign whose GM there still runs this table here.
  const there = await withTimeout(binding.seated({ ...names, kithCampaignId: campaignId }))
  // Only somebody who gave their place up is taken off a site, and only a place taken seats them.
  const seat = change !== 'gaveUp'
  // Changed while the site was at it, whose own ask found nothing to do yet: asked again.
  const changed = async (landedBy?: number) => {
    const now = await playsAt(env, campaignId, userId, seat)
    // Off it again only for a seat Kith asked for: one the site's GM gave them is not Kith's to take.
    // Whatever else gave their place up asks for that itself, dated then.
    const flips = now === !seat && (!seat || landedBy !== undefined)
    if (flips && changes < 3)
      await askSite(
        env,
        {
          ...job,
          change: seat ? 'gaveUp' : 'counted',
          at: Math.floor(Date.now() / 1000),
          step: 0,
          triedAt: undefined,
          landedBy: seat ? landedBy : undefined
        },
        changes + 1
      )
  }
  // As asked already, perhaps by a try that outlasted its time and landed since.
  if (there.seated === seat) {
    // Seated there already, by its own invite say: Kith's too, now they play here.
    if (seat && (await playsAt(env, campaignId, userId)))
      await siteSeatsThem(env, campaignId, userId, site)
    // Off it already: they left there first, or a try's answer was lost. Or a seat is still on
    // its way, so that is only taken as said once it is long past, on a later look.
    if (!seat && (await seatedOnSites(env, campaignId, userId, site))) {
      if (job.step === 0) await rearm(db(env), [againJob({ ...job, step: 1 })])
      else if ((await playsAt(env, campaignId, userId, true)) === false)
        await siteSeatsThemNot(env, campaignId, userId, site)
    }
    // By an earlier try, which takes no minute: a seat its GM made after that is not Kith's.
    return changed(job.triedAt && job.triedAt + 60)
  }
  if (over) return
  // Read now, not before the site answered: they may have left, or come back, meanwhile.
  if ((await playsAt(env, campaignId, userId, !seat)) !== seat) return
  // The GM as the site names them, read as whoever that is here now.
  const theirs = there.gm
  const gm = typeof theirs === 'string' ? await kithPersonOf(env, theirs) : null
  const scope = { circleId: circleOf(campaign), campaignId }
  if (theirs === null || gm === null || !(await canAct(env, gm, scope))) {
    console.log(`${site} has no campaign of these GMs for ${campaignId}`)
    return
  }
  // Whoever runs the site's campaign is no player there to take off, whatever they were here.
  if (!seat && gm === userId) return
  // The site's own name for its GM: what it checks the seat against.
  if (!seat) {
    // Asked again later: the site may know how by then.
    if (!binding.unseat) throw new Error(`${site} takes nobody off yet`)
    const left = await withTimeout(
      binding.unseat({
        ...names,
        kithCampaignId: campaignId,
        gm: theirs,
        leftAt: await leftAt(env, job)
      })
    )
    if (left.ok) await siteSeatsThemNot(env, campaignId, userId, site)
    else {
      await siteSeatsThem(env, campaignId, userId, site)
      console.log(`${site} unseated nobody for ${campaignId}: ${left.refusal}`)
    }
    return changed()
  }
  const user = await db(env)
    .select({
      username: schema.users.username,
      globalName: schema.users.globalName,
      avatar: schema.users.avatar,
      discordId: schema.users.discordId
    })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .get()
  const asked = await askedAt(env, campaignId, userId)
  await siteSeatsThem(env, campaignId, userId, site)
  job.triedAt = Math.floor(Date.now() / 1000)
  // The next try is armed first: this one can be cut short, its seat landing all the same.
  const next = job.step < AGAIN_SECONDS.length ? againJob({ ...job, step: job.step + 1 }) : null
  if (next) await rearm(db(env), [next])
  const answer = await withTimeout(
    binding.seat({
      ...names,
      ...(user?.username ? { username: user.username } : {}),
      name: user?.globalName ?? user?.username ?? '',
      avatarUrl: avatarUrl(user?.discordId ?? null, user?.avatar ?? null),
      kithCampaignId: campaignId,
      gm: theirs,
      ...(asked === undefined ? {} : { invitedAt: asked })
    })
  )
  if (answer.ok) await changed(Math.floor(Date.now() / 1000))
  else {
    await siteSeatsThemNot(env, campaignId, userId, site)
    console.log(`${site} seated nobody for ${campaignId}: ${answer.refusal}`)
    await changed()
  }
  // Answered, and seen to: there is no next try.
  if (next) await db(env).delete(schema.jobs).where(eq(schema.jobs.id, next.id))
}

/**
 * When they came off the table: by its record, or by the signup they gave up, which a "Not
 * this time" ends too, and a place given up under an older removal. No later than Kith asked:
 * Interest withdrawn since ends a signup as well. As it asked, with
 * neither. For a seat Kith asked for that landed after they left, when it had by.
 */
async function leftAt(env: Env, { campaignId, userId, at, landedBy }: SeatJob): Promise<number> {
  if (landedBy !== undefined) return landedBy
  const { signups } = schema
  const out = await db(env)
    .select({ at: signups.updatedAt })
    .from(signups)
    .where(
      and(
        eq(signups.targetType, 'campaign_forming'),
        eq(signups.targetId, campaignId),
        eq(signups.userId, userId),
        eq(signups.state, 'out')
      )
    )
    .get()
  const left = Math.max((await lastLeft(env, campaignId, userId)) ?? 0, out?.at ?? 0)
  return left === 0 ? at : Math.min(left, at)
}

/**
 * Whether they hold a player's place at the table now: on its roster as one who
 * plays, or among a forming table's signups (`hasPlace`). `null` when it is
 * neither yes nor no, and no site is to be told either: its GM, a ghost,
 * somebody waitlisted or Interested (who has no place, if they `gaveUp` one),
 * or one held at the server's door.
 */
export async function playsAt(
  env: Env,
  campaignId: string,
  userId: PersonId,
  gaveUp = false
): Promise<boolean | null> {
  const d = db(env)
  const { campaignMembers, campaigns, signups } = schema
  const seat = await d
    .select({ role: campaignMembers.role, ghost: campaignMembers.ghost })
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, userId)))
    .get()
  if (seat) return seat.role === 'player' && seat.ghost !== 1 ? true : null
  const signup = await d
    .select({ state: campaigns.state, claim: signups.state, placed: sql<number>`(${hasPlace()})` })
    .from(signups)
    .innerJoin(campaigns, eq(campaigns.id, signups.targetId))
    .where(
      and(
        eq(signups.targetType, 'campaign_forming'),
        eq(signups.targetId, campaignId),
        eq(signups.userId, userId),
        ne(signups.state, 'out')
      )
    )
    .get()
  if (!signup || (gaveUp && signup.claim !== 'in')) return false
  return signup.state === 'FORMING' && signup.placed === 1 ? true : null
}
