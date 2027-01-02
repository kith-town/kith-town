import { afterEach, describe, expect, test } from 'bun:test'
import { StCampaignCard, memberCampaign } from '../src/kith/campaign-card'
import type { CampaignCardData, MemberTable } from '../src/kith/campaign-card'
import '../src/kith/campaign-row'
import type { StCampaignRow } from '../src/kith/campaign-row'
import { renderElement } from '../src/ssr'

afterEach(() => {
  document.body.replaceChildren()
})

// An invented campaign: tests use invented games only.
const GAME: CampaignCardData = {
  slug: 'the-salt-road',
  name: 'The Salt Road',
  state: 'FORMING',
  open: true,
  system: 'Mech Game',
  tagline: 'A scrap caravan crosses the wastes.',
  description: 'A longer pitch.',
  url: 'https://kith.town/games/the-salt-road',
  imageUrl: null,
  logoUrl: null,
  next: null,
  players: 3,
  capacity: 5
}

const GAME_DAY = Date.UTC(2026, 11, 11, 23) / 1000

// The same campaign as one of its players sees it.
const MEMBER: CampaignCardData = {
  ...GAME,
  state: 'RUNNING',
  open: false,
  next: Date.UTC(2026, 11, 18, 23) / 1000,
  role: 'player',
  session: 12,
  attendance: [
    { name: 'Ada Grey', answer: 'in' },
    { name: 'rook', answer: 'in' },
    { name: 'Tam  Underhill', answer: 'maybe' },
    { name: 'Bo Orr', answer: null }
  ],
  answer: 'in',
  channel: { name: 'salt-road', server: 'Caravan Club', url: 'https://discord.com/channels/1/2' },
  upcoming: [Date.UTC(2027, 0, 1, 23) / 1000, Date.UTC(2027, 0, 8, 23) / 1000],
  recap: { session: 11, text: 'We crossed the glass.' }
}

async function mount(campaign: CampaignCardData | undefined, attrs = ''): Promise<StCampaignCard> {
  document.body.innerHTML = `<st-campaign-card ${attrs}></st-campaign-card>`
  const card = document.body.firstElementChild as StCampaignCard
  card.campaign = campaign
  await card.updateComplete
  return card
}

const root = (card: Element): ShadowRoot => {
  if (card.shadowRoot === null) throw new Error('no shadow root')
  return card.shadowRoot
}

describe('st-campaign-card', () => {
  test('draws nothing without a campaign', async () => {
    const card = await mount(undefined)
    expect(root(card).querySelector('a')).toBeNull()
  })

  test('links the whole card to the campaign, with its name, line and game', async () => {
    const card = await mount(GAME)
    const link = root(card).querySelector('a')
    expect(link?.getAttribute('href')).toBe(GAME.url)
    expect(root(card).querySelector('h3')?.textContent).toBe('The Salt Road')
    expect(root(card).querySelector('.line')?.textContent).toBe(
      'A scrap caravan crosses the wastes.'
    )
    expect(root(card).querySelector('.system')?.textContent).toBe('Mech Game')
    expect(root(card).querySelector('.crest')?.textContent?.trim()).toBe('S')
    expect(root(card).querySelector('.art')?.className).toBe('art bare')
    expect(root(card).querySelector('.gm')).toBeNull()
    expect(root(card).querySelector('[part="mine"]')).toBeNull()
  })

  test('a reader’s own campaign says so, with its GM; its logo stands in for the initial', async () => {
    const card = await mount({ ...GAME, lead: 'Ada Grey', mine: true, logoUrl: '/logo.png' })
    expect(root(card).querySelector('[part="mine"]')?.textContent).toBe('Yours')
    expect(root(card).querySelector('.gm')?.textContent).toBe('GM: Ada Grey')
    expect(root(card).querySelector('.logo')?.getAttribute('src')).toBe('/logo.png')
    expect(root(card).querySelector('.crest')).toBeNull()
  })

  test('a campaign its reader asked to join says that, in place of “Accepting signups”', async () => {
    const card = await mount({ ...GAME, asked: true })
    expect(root(card).querySelector('[part="asked"]')?.textContent).toBe('You asked to join')
    expect(root(card).querySelector('.state.open')).toBeNull()
  })

  test('an empty by-label drops the Kith.town mark, and a foot with nothing in it', async () => {
    const seats = await mount(GAME, 'by-label=""')
    expect(root(seats).querySelector('.by')).toBeNull()
    expect(root(seats).querySelector('footer')?.textContent).toContain('2 seats open')
    expect(root(seats).querySelector('[part="players"]')).toBeNull()
    const next = Date.UTC(2026, 11, 18, 23) / 1000
    const both = await mount({ ...GAME, next }, 'by-label=""')
    expect(root(both).querySelector('footer')?.textContent).toContain('2 seats open')
    expect(root(both).querySelector('[part="next"]')?.textContent).toMatch(
      /Fri, Dec 18, \d+:00 [AP]M/
    )
    const running = await mount({ ...GAME, open: false, next }, 'by-label=""')
    expect(root(running).querySelector('[part="players"]')?.textContent).toBe('3 players')
    const quiet = await mount({ ...GAME, open: false, players: 0 }, 'by-label=""')
    expect(root(quiet).querySelector('footer')).toBeNull()
  })

  test('signing up: the open tag and the seats left, as squares', async () => {
    const card = await mount(GAME)
    expect(root(card).querySelector('.state.open')?.textContent).toBe('Accepting signups')
    expect(root(card).querySelectorAll('.seats i')).toHaveLength(5)
    expect(root(card).querySelectorAll('.seats i.empty')).toHaveLength(2)
    expect(root(card).querySelector('footer')?.textContent).toContain('2 seats open')
  })

  test('signing up only for a reader who could join; else how it stands', async () => {
    const word = async (game: Partial<CampaignCardData>): Promise<string | null | undefined> =>
      root(await mount({ ...GAME, ...game })).querySelector('.state:not([part="mine"])')
        ?.textContent
    expect(await word({ mine: true })).toBe('Forming')
    expect(await word({ players: 5 })).toBe('Forming')
    expect(await word({ state: 'HIATUS' })).toBe('On a break')
    expect(await word({ concluded: true })).toBe('Concluded')
  })

  test('a campaign you are in is a row: when it meets, or how it stands', async () => {
    const row = document.createElement('st-campaign-row') as StCampaignRow
    row.timeZone = 'America/New_York'
    row.campaign = { ...GAME, next: Date.UTC(2026, 11, 26, 0) / 1000 }
    document.body.append(row)
    await row.updateComplete
    const said = (part: string): string | undefined =>
      row.shadowRoot?.querySelector(`[part="${part}"]`)?.textContent?.trim()
    expect(said('next')).toMatch(/^Fri, Dec 25, 7:00.PM$/)
    expect(said('seats')).toBe('2 seats open')
    expect(row.shadowRoot?.querySelectorAll('.squares i:not(.empty)').length).toBe(3)
    row.campaign = { ...GAME, players: 5 }
    await row.updateComplete
    expect(said('seats')).toBe('Full')
    // A page that has no h2 over its campaigns says so.
    expect(row.shadowRoot?.querySelector('h3')).not.toBeNull()
    row.headingLevel = 2
    await row.updateComplete
    expect(row.shadowRoot?.querySelector('h2')?.textContent).toBe(GAME.name)
    expect(row.shadowRoot?.querySelector('h3')).toBeNull()
    row.campaign = { ...GAME, state: 'HIATUS' }
    await row.updateComplete
    expect(said('next')).toBe('On a break')
    expect(said('seats')).toBe('2 seats open')
    row.campaign = { ...GAME, state: 'HIATUS', open: false }
    await row.updateComplete
    expect(said('seats')).toBeUndefined()
    row.campaign = { ...GAME, concluded: true, open: false, played: 14 }
    await row.updateComplete
    expect(said('seats')).toBeUndefined()
    expect(said('played')).toBe('14 played')
    row.campaign = { ...GAME, state: 'HIATUS' }
    await row.updateComplete
    expect(said('gm')).toBeUndefined()
    row.campaign = { ...GAME, role: 'gm' }
    await row.updateComplete
    expect(said('gm')).toBe('GM')
  })

  test("one seat, a full table and the site's own words", async () => {
    const one = await mount({ ...GAME, players: 4 }, 'seat-label="place left"')
    expect(root(one).querySelector('footer')?.textContent).toContain('1 place left')
    const full = await mount({ ...GAME, players: 5 })
    expect(root(full).querySelector('footer')?.textContent).toContain('Full')
  })

  test('running: when it meets next, and the description when there is no tagline', async () => {
    const card = await mount({
      ...GAME,
      state: 'RUNNING',
      open: false,
      tagline: null,
      next: Date.UTC(2026, 11, 18, 23) / 1000
    })
    expect(root(card).querySelector('.state')?.textContent).toBe('Running')
    expect(root(card).querySelector('[part="next"]')?.textContent).toContain('Next session')
    expect(root(card).querySelector('.line')?.textContent).toBe('A longer pitch.')
    expect(root(card).querySelector('.seats')).toBeNull()
    const forming = await mount({ ...GAME, open: false })
    expect(root(forming).querySelector('.state')?.textContent).toBe('Forming')
  })

  test('dates in the zone it is given', async () => {
    const next = Date.UTC(2026, 11, 18, 23) / 1000
    const game = { ...GAME, state: 'RUNNING' as const, open: false, next }
    const card = await mount(game, 'by-label="" time-zone="Asia/Tokyo"')
    const said = root(card).querySelector('[part="next"]')?.textContent
    expect(said).toContain('19')
    expect(said).toContain('8:00')
    // One nobody knows is left out, never the card with it.
    const lost = await mount(game, 'time-zone="America/New York"')
    expect(root(lost).querySelector('[part="next"]')?.textContent).toContain('Next session')
  })

  test('keeps an art URL as given, escapes nothing but what ends its CSS string', async () => {
    const card = await mount({ ...GAME, imageUrl: 'https://art.example/salt%20road.png?a="b"' })
    const style = root(card).querySelector('.art')?.getAttribute('style') ?? ''
    expect(style).toContain('salt%20road.png')
    expect(style).not.toContain('%2520')
    expect(style).toContain('\\22 b\\22 ')
  })

  test('opens elsewhere with a safe rel when given a target', async () => {
    const card = await mount(GAME, 'target="_blank"')
    const link = root(card).querySelector('a')
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toContain('noopener')
  })

  test('links nowhere rather than to a javascript: address', async () => {
    const hidden = await mount({ ...GAME, url: '\u0001java\tscript:alert(1)' })
    expect(hidden.shadowRoot?.querySelector('a.card')?.hasAttribute('href')).toBe(false)
    const card = await mount({ ...GAME, url: 'javascript:alert(1)' })
    expect(root(card).querySelector('a')?.hasAttribute('href')).toBe(false)
  })

  test('the public card has no member slot', async () => {
    const card = await mount(GAME)
    expect(root(card).querySelector('slot[name="member"]')).toBeNull()
  })

  test('member: a panel, not a link, with the next session, who is coming and the answers', async () => {
    const card = await mount(MEMBER, 'variant="member"')
    const shadow = root(card)
    expect(shadow.querySelector('section')).not.toBeNull()
    expect(shadow.querySelector('a:not(.go):not([target="_blank"])')).toBeNull()
    expect(shadow.querySelector('.table')?.textContent).toBe('The Salt Road')
    expect(shadow.querySelector('[part="next"]')?.textContent).toContain('Session 12')
    expect(shadow.querySelector('[part="next"]')?.textContent).toContain('2 in, 1 maybe')
    const dots = [...shadow.querySelectorAll('.who li')].map(li => [
      li.className,
      li.querySelector('[aria-hidden]')?.textContent
    ])
    expect(dots).toEqual([
      ['in', 'AG'],
      ['in', 'R'],
      ['maybe', 'TU'],
      ['', 'BO']
    ])
    expect(shadow.querySelector('.who')?.getAttribute('aria-label')).toBe('Who’s coming')
    expect(shadow.querySelector('.who .visually-hidden')?.textContent).toBe('Ada Grey: In')
    const pressed = shadow.querySelector('.answers button[aria-pressed="true"]')
    expect(pressed?.textContent?.trim()).toBe('In')
    expect(shadow.querySelector('slot[name="member"]')).not.toBeNull()
    expect(shadow.querySelector('a.go')?.getAttribute('href')).toBe(GAME.url)
    expect(shadow.querySelector('a.go')?.textContent).toContain('Open on Kith.town')
  })

  test('member: the channel, the sessions after it and the last recap', async () => {
    const card = await mount(MEMBER, 'variant="member"')
    const shadow = root(card)
    const channel = shadow.querySelector('[part="channel"]')
    expect(channel?.textContent).toContain('salt-road')
    expect(channel?.textContent).toContain('Caravan Club')
    const open = channel?.querySelector('a')
    expect(open?.getAttribute('href')).toBe('https://discord.com/channels/1/2')
    expect(open?.getAttribute('rel')).toContain('noopener')
    expect(shadow.querySelectorAll('.dates li')).toHaveLength(2)
    expect(shadow.querySelector('[part="recap"] .label')?.textContent).toContain('Session 11')
    expect(shadow.querySelector('.recap')?.textContent).toBe('We crossed the glass.')
  })

  test('member: picking an answer fires st-answer; the card shows what the site hands back', async () => {
    const card = await mount(MEMBER, 'variant="member"')
    const heard: string[] = []
    card.addEventListener('st-answer', event => {
      heard.push((event as CustomEvent<{ answer: string }>).detail.answer)
    })
    const button = (label: string): HTMLButtonElement => {
      const found = [...root(card).querySelectorAll<HTMLButtonElement>('.answers button')].find(
        b => b.textContent?.trim() === label
      )
      if (!found) throw new Error(`no ${label} button`)
      return found
    }
    button('Maybe').click()
    await card.updateComplete
    expect(heard).toEqual(['maybe'])
    expect(button('In').getAttribute('aria-pressed')).toBe('true')

    card.campaign = { ...MEMBER, answer: 'maybe' }
    await card.updateComplete
    expect(button('Maybe').getAttribute('aria-pressed')).toBe('true')
    expect(button('In').getAttribute('aria-pressed')).toBe('false')
  })

  test('member: no answer buttons when the reader cannot answer', async () => {
    const { answer: _, ...unseated } = MEMBER
    const card = await mount(unseated, 'variant="member"')
    expect(root(card).querySelector('.answers')).toBeNull()
  })

  test('member: says how the next session stands', async () => {
    const next = async (extra: Partial<CampaignCardData>): Promise<string> => {
      const card = await mount({ ...MEMBER, ...extra }, 'variant="member"')
      const text = root(card).querySelector('[part="next"]')?.textContent ?? ''
      card.remove()
      return text
    }
    expect(await next({ standing: 'now' })).toContain('On now')
    expect(await next({ standing: 'locked' })).toContain('Answers are closed')
    expect(await next({ standing: 'locked', answer: undefined, said: 'maybe' })).toContain(
      'Your answer: Maybe'
    )
    expect(await next({ standing: 'hold' })).toContain('It may move')
    expect(await next({ standing: 'hold', role: 'gm' })).toContain('Move it or call it off')
    expect(await next({ standing: 'short', needs: 1 })).toContain('1 more needed')
    expect(await next({ countedIn: true, answer: null })).toContain('unless you say Out')
    expect(await next({ countedIn: true, answer: 'in' })).not.toContain('unless you say Out')
    expect(await next({ calledOff: [GAME_DAY] })).toContain('Called off: ')
    expect(await next({ next: null, calledOff: [GAME_DAY] })).toContain('Called off: ')
  })

  test('member: with no channel, offers reminders by email and promises no asking', async () => {
    const card = await mount(
      { ...MEMBER, role: 'gm', next: null, channel: null },
      'variant="member"'
    )
    expect(root(card).querySelector('[part="channel"] a')?.getAttribute('href')).toBe(
      'https://kith.town/account'
    )
    expect(root(card).querySelector('[part="next"]')?.textContent).not.toContain('asks everyone')
  })

  test('member: a seated player with nothing scheduled is still offered reminders', async () => {
    const card = await mount(
      { ...GAME, role: 'player', next: null, channel: null, seated: true },
      'variant="member"'
    )
    expect(root(card).querySelector('[part="channel"]')?.textContent?.trim()).toBe(
      'Get reminders by email'
    )
  })

  test('member: a concluded campaign says so, and has its GM set nothing up', async () => {
    const gone = {
      ...MEMBER,
      role: 'gm',
      next: null,
      channel: null,
      concluded: true,
      again: true
    } as const
    const card = await mount(gone, 'variant="member"')
    const said = card.shadowRoot?.querySelector('[part="next"]')?.textContent ?? ''
    expect(said).toContain('This campaign has concluded.')
    expect(said).not.toContain('Set its day')
    expect(card.shadowRoot?.querySelector('[part="channel"]')).toBeNull()
    expect(card.shadowRoot?.querySelector('[part="go"]')?.textContent).toContain(card.againLabel)
    const played = await mount({ ...gone, again: undefined }, 'variant="member"')
    expect(played.shadowRoot?.querySelector('[part="go"]')?.textContent).toContain(card.kithLabel)
  })

  test('member: with no campaign, keeps its place and says why', async () => {
    const card = await mount(undefined, 'variant="member" waiting="loading"')
    expect(root(card).querySelector('[role="status"]')?.textContent).toContain('Asking Kith.town')
    card.waiting = 'away'
    await card.updateComplete
    expect(root(card).querySelector('[role="status"]')?.textContent).toContain('isn’t answering')
    card.waiting = undefined
    await card.updateComplete
    expect(root(card).querySelector('section')).toBeNull()
  })

  test('member: always open, with the button to Kith.town in its header', async () => {
    const shadow = root(await mount(MEMBER, 'variant="member"'))
    expect(shadow.querySelector('[aria-expanded]')).toBeNull()
    expect(shadow.querySelector('.body')?.hasAttribute('hidden')).toBe(false)
    expect(shadow.querySelector('header a.go')).not.toBeNull()
    expect(shadow.querySelectorAll('.beside > .column')).toHaveLength(2)
  })

  test('member: one column when nothing goes beside the next session', async () => {
    const { channel: _, upcoming: __, ...alone } = MEMBER
    const shadow = root(await mount(alone, 'variant="member"'))
    expect(shadow.querySelector('.beside')).toBeNull()
    expect(shadow.querySelectorAll('.column')).toHaveLength(1)
  })

  test('member: drawn in the colours and type of the site it is on', () => {
    const css = [StCampaignCard.styles].flat(3).map(String).join('')
    // Its own surfaces would make it a piece of another site; only the mark is Kith.town's.
    expect(css).not.toMatch(/--_(raised|ground|ink|font-body): light-dark/)
    expect(css).not.toContain('color-scheme')
  })

  test("member: on the server, times are UTC and say so: it knows no reader's zone", async () => {
    const html = await renderElement('st-campaign-card', {
      variant: 'member',
      campaign: JSON.stringify(MEMBER)
    })
    expect(html).toContain('11:00 PM UTC')
  })

  test('member, for a GM with nothing set up: how to set it up, and the schedule button', async () => {
    const card = await mount(
      { ...GAME, role: 'gm', next: null, channel: null, attendance: [], recap: null },
      'variant="member"'
    )
    const shadow = root(card)
    expect(shadow.querySelector('[part="next"]')?.textContent).toContain('Nothing scheduled yet')
    expect(shadow.querySelector('[part="next"]')?.textContent).toContain('Set its day on Kith')
    expect(shadow.querySelector('[part="channel"]')?.textContent).toContain('No channel yet')
    expect(shadow.querySelector('.answers')).toBeNull()
    expect(shadow.querySelector('[part="recap"]')).toBeNull()
    expect(shadow.querySelector('a.go')?.textContent).toContain('Schedule it on Kith.town')
  })

  test('member: a player sees no set-up words and no empty channel', async () => {
    const card = await mount(
      { ...GAME, role: 'player', next: null, channel: null },
      'variant="member"'
    )
    expect(root(card).querySelector('[part="next"]')?.textContent).not.toContain('Set its day')
    expect(root(card).querySelector('[part="channel"]')).toBeNull()
  })

  test('member: never links a channel to a javascript: address', async () => {
    const card = await mount(
      { ...MEMBER, channel: { name: 'x', url: 'javascript:alert(1)' } },
      'variant="member"'
    )
    expect(root(card).querySelector('[part="channel"] a')).toBeNull()
  })

  test('renders on the server from the campaign as JSON', async () => {
    const html = await renderElement('st-campaign-card', { campaign: JSON.stringify(GAME) })
    expect(html).toContain('The Salt Road')
    expect(html).toContain('2 seats open')
  })

  test("member: a tally stands in for names, and a nameless channel gets the site's words", async () => {
    const { attendance: _, ...unnamed } = MEMBER
    const card = await mount(
      {
        ...unnamed,
        tally: { in: 3, maybe: 0, out: 1 },
        channel: { url: 'https://discord.com/channels/1/2' }
      },
      'variant="member" channel-name-label="Our channel"'
    )
    expect(root(card).querySelector('[part="next"]')?.textContent).toContain('3 in, 1 out')
    expect(root(card).querySelector('.who')).toBeNull()
    expect(root(card).querySelector('[part="channel"] strong')?.textContent).toBe('Our channel')
  })
})

describe('memberCampaign', () => {
  const TABLE: MemberTable = {
    campaignId: 'c1',
    name: 'The Salt Road',
    url: 'https://kith.town/table/campaign/c1',
    runs: false,
    next: {
      startsAt: 4_000_000_000,
      canAnswer: true,
      myIntent: null,
      tally: { in: 2, maybe: 1, out: 0 }
    },
    upcoming: [{ startsAt: 200 }, { startsAt: 300 }],
    channel: { guildId: '11', channelId: '22' },
    recent: [
      { number: 5, recaps: [] },
      { number: 4, recaps: [{ body: 'An early word.' }, { body: 'We crossed the glass.' }] }
    ]
  }

  test('carries the note its GM wrote the party, which the card shows whole', async () => {
    const next = { ...TABLE.next!, note: 'Level up before Saturday' }
    const card = new StCampaignCard()
    card.variant = 'member'
    card.campaign = memberCampaign({ ...TABLE, next })
    document.body.append(card)
    await card.updateComplete
    expect(card.shadowRoot?.querySelector('[part=note]')?.textContent).toBe(next.note)
    card.campaign = memberCampaign(TABLE)
    await card.updateComplete
    expect(card.shadowRoot?.querySelector('[part=note]')).toBeNull()
  })

  test("is a player's card: next session, tally, their open answer, channel, dates and newest recap", () => {
    const card = memberCampaign(TABLE)
    expect(card).toMatchObject({
      slug: 'c1',
      name: 'The Salt Road',
      url: TABLE.url,
      next: 4_000_000_000,
      role: 'player',
      tally: { in: 2, maybe: 1, out: 0 },
      answer: null,
      channel: { url: 'https://discord.com/channels/11/22' },
      upcoming: [200, 300],
      recap: { session: 4, text: 'We crossed the glass.' }
    })
  })

  test('names the next session as Kith does, less the campaign the card already names', () => {
    const named = (title: string) =>
      memberCampaign({
        ...TABLE,
        next: TABLE.next && { ...TABLE.next, title, campaignName: 'The Salt Road' }
      })
    expect(named('The Salt Road — Session 0').sessionName).toBe('Session 0')
    expect(named('The Salt Road').sessionName).toBeUndefined()
    const card = document.createElement('st-campaign-card') as StCampaignCard
    card.variant = 'member'
    card.campaign = named('The Salt Road — Session 0')
    document.body.append(card)
    return card.updateComplete.then(() =>
      expect(card.shadowRoot?.querySelector('[part="next"]')?.textContent).toContain(
        'Session 0 · 2 in, 1 maybe'
      )
    )
  })

  test('a GM of a table with nothing set up; no answer when they cannot give one', () => {
    const card = memberCampaign({ ...TABLE, runs: true, next: null, channel: null, recent: [] })
    expect(card.role).toBe('gm')
    expect(memberCampaign({ ...TABLE, gm: true }).role).toBe('gm')
    expect(card.next).toBeNull()
    expect(card.answer).toBeUndefined()
    expect(card.channel).toBeNull()
    expect(card.recap).toBeNull()
    const seatless = memberCampaign({
      ...TABLE,
      next: { startsAt: 100, canAnswer: false, myIntent: 'in', tally: { in: 1, maybe: 0, out: 0 } }
    })
    expect(seatless.answer).toBeUndefined()
    expect(seatless.said).toBe('in')
  })

  test('how the next session stands, from what Kith says of it', () => {
    const now = Math.floor(Date.now() / 1000)
    const card = (next: object) =>
      memberCampaign({
        ...TABLE,
        next: { ...TABLE.next, startsAt: now + 60, endsAt: now + 120, ...next } as never
      })
    expect(card({ state: 'SCHEDULED' }).standing).toBeUndefined()
    expect(card({ state: 'LOCKED' }).standing).toBe('locked')
    expect(card({ state: 'LOCKED', startsAt: now - 60 }).standing).toBe('now')
    expect(card({ state: 'JEOPARDY', inJeopardy: true }).standing).toBe('hold')
    // Kith marks it while a vote on another date is open, whoever has said In since.
    const voting = { inJeopardy: true, quorum: { rule: 'unanimous', met: true } }
    expect(card(voting).standing).toBe('hold')
    const objected = { quorum: { rule: 'unanimous', met: false } }
    expect(card(objected).standing).toBe('hold')
    expect(card({ ...objected, startsAt: now - 60 }).standing).toBe('now')
    const count = { rule: 'quorum', met: false, required: 4, saidIn: 3 }
    expect(card({ inJeopardy: true, quorum: count })).toMatchObject({ standing: 'short', needs: 1 })
    expect(card({ quorum: count }).standing).toBe('short')
    expect(card({ quorum: { ...count, confirmed: true } }).standing).toBeUndefined()
    expect(card({ quorum: count, startsAt: now - 60 }).standing).toBe('now')
    expect(card({ inJeopardy: true, quorum: count, startsAt: now - 60 }).standing).toBe('short')
    expect(card({ quorum: { rule: 'unanimous', met: true } }).countedIn).toBe(true)
    expect(card({ quorum: { rule: 'quorum', met: true } }).countedIn).toBe(false)
    expect(card({ inJeopardy: true, startsAt: now - 60 }).answer).toBeUndefined()
    expect(card({ startsAt: now - 60, endsAt: now - 30 }).answer).toBeUndefined()
    // Read before it began and drawn after: no buttons that would be refused.
    expect(card({}).answer).toBeNull()
    expect(card({ startsAt: now - 60, myIntent: 'in' })).toMatchObject({
      answer: undefined,
      said: 'in'
    })
  })
})
