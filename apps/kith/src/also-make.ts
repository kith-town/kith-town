/**
 * A campaign made on Kith, made on a game site too (`src/sites.ts` says how the two meet).
 * Asked for by `src/site-making.ts`, which holds the campaign for one site meanwhile.
 */
import { eq } from 'drizzle-orm'
import { db, schema } from './db/index.ts'
import type { Env } from './env.ts'
import { avatarUrl } from './hub/people.ts'
import type { PersonId } from './people.ts'
import { linkMade } from './site-arrival.ts'
import { askLink, makeLink } from './site-linking.ts'
import { siteNamesOf } from './site-names.ts'
import {
  isHttps,
  KITH_ID,
  type KithSiteBinding,
  lacksMethod,
  type Site,
  SITES,
  SiteTimeout,
  withTimeout
} from './sites.ts'

/** What the GM is told of the site: its page there, or why it isn't made. */
export type AlsoMade = { site: Site; url: string } | { site: Site; refusal: string; slow?: true }

/**
 * Make the table `campaignId` on `site` too, for `actor`, and keep the page
 * the site answers as one of its links. Never throws: a site away or refusing
 * is answered in words.
 */
export async function alsoMakeOn(
  env: Env,
  site: Site,
  campaignId: string,
  actor: PersonId,
  /** The request's `waitUntil`: a site too slow to answer in time finishes, and is linked, after. */
  waitUntil: (work: Promise<unknown>) => void = () => undefined,
  /** They had it here already, and it was not made just now. */
  already = false
): Promise<AlsoMade> {
  const { name, binding } = SITES[site]
  const away: AlsoMade = {
    site,
    refusal: `${name} couldn’t be reached, so the campaign is on Kith.town only for now. Make it there later, from its Settings tab.`
  }
  // The sites read a Kith table's id as `kithtown/client` does: 64 characters at most.
  if (!KITH_ID.test(campaignId))
    return {
      site,
      refusal: `The name it was made with is too long for ${name}, so it is on Kith.town only.`
    }
  const bound = binding(env)
  if (bound === undefined) return away
  try {
    const d = db(env)
    const [user, campaign] = await Promise.all([
      d
        .select({
          username: schema.users.username,
          globalName: schema.users.globalName,
          avatar: schema.users.avatar,
          discordId: schema.users.discordId
        })
        .from(schema.users)
        .where(eq(schema.users.id, actor))
        .get(),
      d
        .select({ name: schema.campaigns.name })
        .from(schema.campaigns)
        .where(eq(schema.campaigns.id, campaignId))
        .get()
    ])
    if (!campaign) return away
    // The site's work and keeping its page here, as one: finished after the answer if slow.
    const work = (async (): Promise<AlsoMade> => {
      const linked = await askLink(env, site, { campaignId, name: campaign.name, gm: actor })
      const answer =
        linked ??
        (await bound.provision({
          ...(await siteNamesOf(env, actor)),
          ...(user?.username ? { username: user.username } : {}),
          name: user?.globalName ?? user?.username ?? '',
          avatarUrl: avatarUrl(user?.discordId ?? null, user?.avatar ?? null),
          kithCampaignId: campaignId,
          campaignName: campaign.name
        }))
      if (!answer.ok) return { site, refusal: `${name} said: ${answer.refusal}` }
      if (!isHttps(answer.url)) {
        console.error(`${site} answered a page that is not https`, answer.url)
        return {
          site,
          refusal: `${name} made the campaign, but its page there couldn’t be kept here. Find it in your campaigns on ${name}.`
        }
      }
      // Asked about one made before, a site may answer the campaign it made for it once, which
      // its GM has linked to another since.
      if (already && linked === null && !(await holds(bound, campaignId)))
        return {
          site,
          refusal: `${name} has a campaign it made for this one before, and it isn’t linked to this one any more. Link it there again, or delete it there and try again.`
        }
      try {
        const page = linkMade(env, {
          campaignId,
          site,
          label: name,
          url: answer.url,
          name: campaign.name,
          already,
          actor
        })
        // In one batch, or a try again would find it taken.
        if (linked?.ok)
          await makeLink(
            env,
            {
              campaignId,
              site,
              siteCampaignId: linked.siteCampaignId,
              gm: actor,
              siteName: linked.name,
              side: linked
            },
            page
          )
        else await env.DB.batch(page)
      } catch (error) {
        // Made there; only the link here is missing. The GM still gets the page, or, with
        // it on the Settings tab to do again, is asked to.
        console.error(`${site} link not kept`, error)
        if (already)
          return { site, refusal: `${name} has it now, but it isn’t linked here yet. Try again.` }
      }
      return { site, url: answer.url }
    })()
    try {
      return await withTimeout(work)
    } catch (error) {
      if (!(error instanceof SiteTimeout)) throw error
      waitUntil(
        work.then(
          late => {
            if ('refusal' in late)
              console.error(`${site} refused a campaign late`, campaignId, late.refusal)
          },
          (late: unknown) => console.error(`${site} provision failed late`, late)
        )
      )
      return {
        site,
        refusal: `${name} is taking a while. It will be linked here once it is made there.`,
        slow: true
      }
    }
  } catch (error) {
    // Away, or a read here failing: the table is made on Kith all the same.
    console.error(`${site} provision failed`, error)
    return away
  }
}

/** Whether the site has a campaign linked to this one. One from before it could say is taken to. */
const holds = (site: KithSiteBinding, kithCampaignId: string): Promise<boolean> =>
  site.linked({ kithCampaignId }).catch((error: unknown) => {
    if (lacksMethod(error)) return true
    throw error
  })
