/**
 * What passes between Kith and a game site about a campaign, for the contract
 * (`packages/client/openapi.json`): a site's calls through KithGateway
 * (`src/gateway/`), which answers them itself, so none is a route here; and Kith's calls to a
 * site's `KithSite` entrypoint (`kithtown/worker/kith`), as webhooks.
 *
 * Kith keeps a campaign's name, GM, players, invite and channel. A site keeps a whole copy
 * with a number, takes one with a higher number than it has and lets any other go.
 */
import { type OpenAPIHono, z } from '@hono/zod-openapi'
import { SITE_CAMPAIGN_ID_LIMIT, SITE_NAME_LIMIT } from '../../sites/hosts.ts'
import { body, json, refusal, type V1Env } from './http.ts'

/** A Kith campaign id the sites take, and who a site may name somebody as. */
export const KithId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const Named = z.string().regex(/^(?:\d{17,20}|account:[A-Za-z0-9_-]{1,64})$/)
const SiteId = z.string().trim().min(1).max(SITE_CAMPAIGN_ID_LIMIT)
const Name = z.string().trim().min(1).max(SITE_NAME_LIMIT)
const https = z
  .string()
  .max(2000)
  .refine(url => /^https:\/\//i.test(url) && URL.canParse(url), 'An https address.')

export const CampaignPerson = z
  .object({
    person: z.string().openapi({
      description:
        'Kith’s own id for them, which a change names them by. It may be another in a later copy, once two of their accounts are made one, so find the site’s account by the names below.'
    }),
    accountId: z.string().optional().openapi({ description: 'Their Kith account.' }),
    discordId: z.string().optional().openapi({ description: 'The Discord they signed up with.' }),
    attachedDiscord: z.string().optional().openapi({
      description: 'A Discord attached to an account from an email or Google sign-up.'
    }),
    username: z.string().optional().openapi({ description: 'Their Discord username.' }),
    name: z.string().openapi({ description: 'Blank when Kith knows none.' }),
    avatarUrl: z.string().nullable()
  })
  .openapi('CampaignPerson')

export const CampaignCopy = z
  .object({
    link: z.string().openapi({
      description: 'The link between the two campaigns, which a change is asked by..'
    }),
    number: z.number().int().openapi({
      description:
        'Take a copy only when this is higher than the one you have, whichever link that was by.'
    }),
    campaignId: KithId,
    siteCampaignId: z.string().openapi({ description: 'The site’s own id for its campaign.' }),
    name: z.string(),
    state: z.enum(['forming', 'running', 'ended']),
    shown: z.boolean().openapi({
      description: 'False while its GM’s Kith account is switched off: show it nowhere.'
    }),
    gm: CampaignPerson,
    players: z.array(CampaignPerson).openapi({
      description:
        'Everybody else on it, whole: seat who is new, take off who is not here, and refuse none for want of room. Another person who runs it on Kith is one of them.'
    }),
    invite: z.string().nullable().openapi({
      description: 'The campaign’s one invite code (`kith.town/invite/<code>`), if it takes one.'
    }),
    channel: z.object({ guildId: z.string(), channelId: z.string() }).nullable().openapi({
      description:
        'Its Discord channel on Kith. Null for one without: no campaign needs one. A channel picked on the site, as for its dice rolls, is the site’s own: a copy never sets or clears it.'
    })
  })
  .openapi('CampaignCopy')

const Player = z.object({
  person: Named.openapi({ description: 'Their Discord id, or `account:<Kith account>`.' }),
  name: z.string().max(100).optional().openapi({
    description: 'Kept only for somebody Kith has no name for yet.'
  })
})

/** What a site has of a campaign as it is linked. */
const siteSide = {
  url: https.openapi({ description: 'The campaign’s page on the site.' }),
  takes: z.number().int().min(0).nullable().openapi({
    description: 'The most players the site takes, its GM not counted. Null for any number.'
  }),
  players: z.array(Player).max(200).openapi({
    description: 'Who plays on it there. Kith seats those it doesn’t have, and takes nobody off.'
  })
}

const SiteCampaign = z.object({ campaignId: KithId, name: z.string() })

export const SiteCampaignStart = z
  .object({
    siteCampaignId: SiteId,
    name: Name,
    campaignId: KithId.optional().openapi({
      description: 'One of `GET /site-campaigns`, to be its Kith side. Left out, Kith makes one.'
    }),
    site: z.object(siteSide).optional().openapi({
      description: 'Send it once your site keeps copies: the answer then has the first.'
    })
  })
  .openapi('SiteCampaignStart')

const SiteCampaignStarted = z.object({
  campaignId: KithId,
  copy: CampaignCopy.optional().openapi({
    description:
      'Left out for a GM who has never signed in to Kith, or a site that sent no `site`: the campaign stays the site’s own until Kith asks to link it.'
  })
})

export const CampaignChange = z
  .discriminatedUnion('change', [
    z.object({
      change: z.literal('join'),
      invite: z.string().max(64).optional().openapi({
        description:
          'The code they followed. Left out for an invite of your site’s own from before it was linked.'
      })
    }),
    z.object({ change: z.literal('leave') }),
    z.object({ change: z.literal('remove'), person: z.string().min(1).max(80) }),
    z.object({ change: z.literal('rename'), name: Name }),
    z.object({ change: z.literal('hand-over'), person: z.string().min(1).max(80) }),
    z.object({
      change: z.literal('new-invite'),
      replaces: z.string().max(64).nullable().openapi({
        description: 'The code you have, so asking twice makes one new code.'
      })
    }),
    z.object({ change: z.literal('delete') })
  ])
  .openapi('CampaignChange')

export const CampaignChanged = z
  .object({
    outcome: z.enum(['done', 'waitlisted', 'removed', 'asked', 'kept']).openapi({
      description:
        '`waitlisted`: joined, behind a full campaign that is still forming. For a deleted one, what became of Kith’s: `removed` too, its GM `asked` whether to end it, or `kept` for the other site.'
    }),
    copy: z
      .union([CampaignCopy, z.null()])
      .openapi({ description: 'Null once it is no longer linked.' })
  })
  .openapi('CampaignChanged')

export const SiteLinkAsk = z
  .object({
    kithCampaignId: KithId,
    siteCampaignId: z.string().optional().openapi({
      description:
        'The site’s campaign to link. Left out: the one linked to it already, else a new one for this GM.'
    }),
    name: z.string(),
    gm: CampaignPerson
  })
  .openapi('SiteLinkAsk')

const Refused = z.object({ ok: z.literal(false), refusal: z.string() })
export const SiteLinkAnswer = z
  .discriminatedUnion('ok', [
    z.object({
      ok: z.literal(true),
      siteCampaignId: SiteId,
      name: z.string().optional().openapi({ description: 'What the site calls it now.' }),
      ...siteSide
    }),
    Refused
  ])
  .openapi('SiteLinkAnswer')

export const CopyAnswer = z
  .union([
    z.object({
      number: z.number().int().openapi({
        description:
          'The number of the copy the site has for this link now, whether or not it took this one.'
      })
    }),
    z.object({
      gone: z.literal(true).openapi({ description: 'The site has no such campaign any more.' })
    })
  ])
  .openapi('CopyAnswer')

const Names = z.object({
  accountId: z.string().optional(),
  discordId: z.string().optional(),
  attachedDiscord: z.string().optional()
})

export const SitePlayed = z
  .object({
    startsAt: z.number().int().openapi({ description: 'When they began, unix seconds.' }),
    endsAt: z.number().int().openapi({ description: 'When they stopped, unix seconds.' }),
    people: z.array(KithId).min(1).max(200).openapi({
      description: 'Who the site saw play, each by the `person` its copy has them as.'
    })
  })
  .openapi('SitePlayed')

export const SitePlayedAnswer = z
  .object({
    recorded: z.boolean().openapi({
      description:
        'Kith wrote it down as a session. False when it was one on the calendar, or told of before.'
    })
  })
  .openapi('SitePlayedAnswer')

const viewer = {
  headers: z.object({
    'kith-viewer': z.string().openapi({
      description: 'Who is asking: their Discord id, or `account:<Kith account>`.'
    })
  })
}
const GATEWAY = 'A game site’s Worker only, through its KithGateway binding.'
const link = z.object({
  id: z.string().openapi({ description: 'A copy’s `link`.' })
})

/** The site calls and webhooks, on the contract alone. */
export function describeSites(v1: OpenAPIHono<V1Env>): void {
  const it = v1.openAPIRegistry
  it.registerPath({
    method: 'get',
    path: '/site-campaigns',
    summary: 'The campaigns the viewer runs that no game site has yet, newest first',
    description: GATEWAY,
    request: viewer,
    responses: {
      200: json(z.object({ campaigns: z.array(SiteCampaign) }), 'The campaigns'),
      403: refusal('They have no Kith.town account, or it is deleted')
    }
  })
  it.registerPath({
    method: 'post',
    path: '/site-campaigns',
    summary: 'Give the viewer’s campaign on a game site its Kith side: a new one, or one they pick',
    description: `${GATEWAY} Asked again for the same campaign, it answers the same.`,
    request: { ...viewer, ...body(SiteCampaignStart) },
    responses: {
      200: json(SiteCampaignStarted, 'It had one'),
      201: json(SiteCampaignStarted, 'It has one now'),
      400: refusal('Not such an ask'),
      403: refusal('They have no Kith.town account'),
      409: refusal('It is another GM’s, or the one they picked can’t be linked'),
      503: refusal('Another site can’t say just now whether the one they picked is free')
    }
  })
  it.registerPath({
    method: 'get',
    path: '/site-campaigns/{id}',
    summary: 'The newest copy of a linked campaign',
    description: `${GATEWAY} For its nightly check, so it names nobody.`,
    request: {
      params: link,
      query: z.object({
        holds: z.string().optional().openapi({
          description: 'The number you have: the answer’s is higher where Kith’s was put back.'
        })
      })
    },
    responses: {
      200: json(CampaignCopy, 'The copy'),
      404: refusal('No longer linked: the campaign is the site’s own')
    }
  })
  it.registerPath({
    method: 'post',
    path: '/site-campaigns/{id}/changes',
    summary: 'Change a linked campaign, as the viewer',
    description: `${GATEWAY} Join, leave, take somebody off, rename, hand over, replace the invite, or delete. Each says how things should be, so asking again after no answer is safe. Keep the copy it answers; change nothing on your site first.`,
    request: { params: link, ...viewer, ...body(CampaignChange) },
    responses: {
      200: json(CampaignChanged, 'Done, with the campaign as it is now'),
      400: refusal('Not such a change'),
      403: refusal('Not theirs to change, in words for them'),
      404: refusal('No longer linked: the campaign is the site’s own'),
      409: refusal('It can’t be done, in words for them')
    }
  })
  it.registerPath({
    method: 'post',
    path: '/site-campaigns/{id}/played',
    summary: 'Say a linked campaign’s group has played',
    description: `${GATEWAY} Said once they have stopped, and by the site, so it names nobody as the viewer. Kith writes down a session nobody had scheduled, and its GM is asked for a recap as after any other. Asking again after no answer is safe.`,
    request: { params: link, ...body(SitePlayed) },
    responses: {
      200: json(SitePlayedAnswer, 'Kith has it'),
      400: refusal('Not a session that has ended'),
      404: refusal('No longer linked: the campaign is the site’s own')
    }
  })
  it.registerPath({
    method: 'post',
    path: '/forget-characters',
    summary:
      'Take the viewer’s characters from this game site off Kith, as their account there goes',
    description: GATEWAY,
    request: { ...viewer, ...body(z.object({ names: z.array(z.string()) })) },
    responses: { 204: { description: 'They are off' }, 400: refusal('Not a list of names') }
  })
  it.registerPath({
    method: 'post',
    path: '/site-campaign-gone',
    summary: 'The viewer deleted their campaign on a game site: what becomes of its Kith side',
    description: `${GATEWAY} For one that never had a copy; a linked one is deleted by its \`changes\`.`,
    request: { ...viewer, ...body(z.object({ campaignId: KithId })) },
    responses: {
      200: json(
        z.object({
          outcome: z.enum(['removed', 'asked', 'kept']).openapi({
            description:
              '`removed`: it never met and had no date. `asked`: its GM is asked on Kith whether to end it. `kept`: not theirs, or the other site plays it.'
          })
        }),
        'What became of it'
      ),
      400: refusal('No such id')
    }
  })
  it.registerPath({
    method: 'post',
    path: '/site-campaign-changed',
    summary: 'Rename the viewer’s campaign on a game site, or hand it to another GM',
    description: `${GATEWAY} For one with no copy yet; a linked one is changed by its \`changes\`. Change it on your site once this answers \`changed\` or \`none\`.`,
    request: {
      ...viewer,
      ...body(
        z.object({
          siteCampaignId: SiteId,
          campaignId: KithId.optional(),
          name: Name.optional(),
          gm: Named.optional()
        })
      )
    },
    responses: {
      200: json(
        z.object({
          outcome: z.enum(['changed', 'none', 'unknown-gm', 'elsewhere', 'later']).openapi({
            description:
              '`none`: Kith has none of theirs for it. Refused: `unknown-gm`, Kith can’t name them; `elsewhere`, another site plays it too; `later`, try again.'
          })
        }),
        'What was done'
      ),
      400: refusal('Not such a change')
    }
  })

  const TO_SITE = 'Called on the site’s `KithSite` entrypoint, by Kith’s own binding only.'
  it.registerWebhook({
    method: 'post',
    path: 'campaign',
    summary: 'A linked campaign as it is now',
    description: `${TO_SITE} Sent after every change, and again until the site answers with this number or a higher one.`,
    request: body(CampaignCopy),
    responses: { 200: json(CopyAnswer, 'What the site has now') }
  })
  it.registerWebhook({
    method: 'post',
    path: 'link',
    summary: 'Link a campaign on the site to one on Kith, making it if there is none',
    description: `${TO_SITE} Asked again, it answers the same. The first copy follows.`,
    request: body(SiteLinkAsk),
    responses: { 200: json(SiteLinkAnswer, 'What the site has of it, or why not in words') }
  })
  it.registerWebhook({
    method: 'post',
    path: 'stopped',
    summary: 'The Stop Sign went up or came down',
    description: `${TO_SITE} Both keep it, so it works while the other is away.`,
    request: body(
      z.object({
        kithCampaignId: KithId,
        rev: z.number().int().openapi({ description: 'Let go any lower than the last.' }),
        up: z.array(
          z.object({
            id: z.string(),
            person: Names,
            name: z.string().openapi({ description: 'For `gm` alone.' }),
            gm: Names.nullable()
          })
        )
      })
    ),
    responses: {
      200: json(
        z.object({ ok: z.literal(true), lifted: z.array(z.string()) }),
        'The presses of `up` taken down on the site'
      )
    }
  })
  it.registerWebhook({
    method: 'post',
    path: 'account',
    summary: 'Whether somebody has an account on the site',
    description: TO_SITE,
    request: body(Names),
    responses: {
      200: json(z.object({ held: z.boolean(), url: z.string() }), 'And the page that manages it')
    }
  })
  it.registerWebhook({
    method: 'post',
    path: 'characters',
    summary: 'Who plays which character on a linked campaign, as it is now',
    description: `${TO_SITE} Asked each time Kith shows them. Leave out a player with none; when you can’t say, refuse or throw, never answer an empty list.`,
    request: body(z.object({ kithCampaignId: KithId, siteCampaignId: SiteId })),
    responses: {
      200: json(
        z.discriminatedUnion('ok', [
          z.object({
            ok: z.literal(true),
            characters: z.array(
              z.object({
                person: Named,
                name: z.string(),
                sheetUrl: https.nullable().openapi({ description: 'Null for a private sheet.' })
              })
            )
          }),
          Refused
        ]),
        'The characters, or why not in words'
      )
    }
  })
}
