import { expect, test, type Page } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home.ts'
import { DAY, NOW, me, plan, row, tables } from './lantern.ts'
import { SIGNED_IN, standIn } from './stand-in.ts'

/** Before a campaign's regular sessions: its checklist, its Session 0s, and what a survey came back with. */
const person = (id: string, name: string) => ({ id, name, avatarUrl: null })
const [cleo, bram, ines] = [person('p-1', 'Cleo'), person('p-2', 'Bram'), person('p-3', 'Ines')]
const survey = {
  id: 'sv-1',
  campaignId: 'lantern-road',
  title: 'Session Zero Checklist',
  createdAt: NOW - 3 * DAY,
  closedAt: null,
  answered: 3,
  waiting: [person('p-4', 'Nell')],
  questions: [
    {
      id: 'q1',
      prompt: 'How dark should it get?',
      kind: 'choice',
      choices: ['Storybook', 'Eerie', 'Grim']
    },
    { id: 'q2', prompt: 'What do you want to see on the road?', kind: 'text' },
    { id: 'q3', prompt: 'Anything we leave out?', kind: 'text' }
  ],
  answers: [
    {
      person: cleo,
      at: NOW - DAY,
      answers: { q1: 'Eerie', q2: 'Old inns with older owners.\nA rival with a better lamp.' }
    },
    { person: bram, at: NOW - DAY, answers: { q1: 'Eerie', q2: 'Fog.', q3: 'Spiders, please.' } },
    { person: ines, at: NOW - DAY, answers: { q1: 'Storybook' } }
  ]
}
const zero = row(1, NOW + 6 * DAY, {
  title: 'The Lantern Road — Session 0, part 2',
  campaignId: 'lantern-road'
})
const waiting = { ...plan([]), id: 'lantern-road', state: 'FORMING', nextStates: ['CONCLUDED'] }
/** No session settled yet. */
const record = {
  sessions: [],
  members: [],
  note: '',
  schedule: { mostRescheduled: null, averageLeadSeconds: null, confirmed: 0 },
  polls: [],
  log: []
}
const members = {
  members: [],
  signups: [{ person: cleo, state: 'in', characterName: null }],
  invited: [],
  joining: [],
  acceptingSignups: true,
  full: false,
  asks: null
}

async function open(page: Page, path: string, over: Parameters<typeof standIn>[1] = {}) {
  const listing = { ...CAMPAIGN_HOME.listing, state: 'FORMING', open: true, mine: null }
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': {
      tables: [{ ...tables.tables[0], id: 'lantern-road', state: 'FORMING' }]
    },
    'GET /me/survey-templates': { templates: [] },
    'GET /homes/lantern-road': {
      asOf: NOW,
      home: {
        ...CAMPAIGN_HOME,
        listing,
        canEdit: true,
        canName: true,
        upcoming: [zero],
        past: [
          { sessionId: 's0', number: null, title: 'Session 0', startsAt: NOW - 8 * DAY, recaps: [] }
        ]
      }
    },
    'GET /campaigns/lantern-road/plan': waiting,
    'GET /campaigns/lantern-road/record': record,
    'GET /campaigns/lantern-road/members': members,
    'GET /campaigns/lantern-road/invite': { url: 'https://kith.town/i/abc', code: 'abc' },
    'GET /campaigns/lantern-road/surveys': {
      campaign: 'The Lantern Road',
      players: 4,
      surveys: [survey]
    },
    'GET /listings/campaign/lantern-road': { asOf: NOW, listing },
    ...over
  })
  await page.goto(path)
}

test('the Session 0 checklist ticks off what is there, and nothing starts the campaign', async ({
  page
}) => {
  let sent: unknown
  await open(page, '/campaigns/lantern-road', {
    'PATCH /campaigns/lantern-road': route => {
      sent = route.request().postDataJSON()
      return route.fulfill({ json: { ...waiting, acceptingSignups: false } })
    }
  })
  const list = page.locator('section', {
    has: page.getByRole('heading', { name: 'Session 0 checklist' })
  })
  await expect(list.getByRole('heading', { level: 3 })).toHaveText([
    'Players (done)',
    'Session 0 (done)',
    'Survey (done)',
    'Regular time (to do)'
  ])
  await expect(list.locator('.zeros li')).toHaveText([
    /^Session 0 Played/,
    /part 2 Already scheduled/
  ])
  await expect(list).toContainText('Session Zero Checklist: 3 of 4 answered.')
  await expect(page.getByRole('button', { name: /start/i })).toHaveCount(0)
  await expect(page.getByText('Forming')).toHaveCount(0)
  await list.getByRole('switch', { name: 'Accepting signups' }).click()
  await expect.poll(() => sent).toEqual({ acceptingSignups: false })
  await list.getByRole('link', { name: 'Add a date' }).click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Session 0, part 3')
})

test('with no Session 0 yet, the checklist offers one', async ({ page }) => {
  await open(page, '/campaigns/lantern-road', {
    'GET /homes/lantern-road': {
      asOf: NOW,
      home: {
        ...CAMPAIGN_HOME,
        listing: { ...CAMPAIGN_HOME.listing, state: 'FORMING' },
        canName: true
      }
    }
  })
  await page.getByRole('link', { name: 'Add a date' }).click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Session 0')
})

test('the Inbox’s link opens the date poll, and sending it leaves its answers a click away', async ({
  page
}) => {
  let polls: object[] = []
  let sent: { slots: { startsAt: number; endsAt: number }[] } | null = null
  await open(page, '/campaigns/lantern-road#find-a-date', {
    'GET /campaigns/lantern-road/record': route => route.fulfill({ json: { ...record, polls } }),
    'POST /campaigns/lantern-road/poll': route => {
      sent = route.request().postDataJSON()
      polls = [
        { id: 'poll-1', targetSessionId: null, state: 'OPEN', closesAt: NOW + 2 * DAY, dates: [{}] }
      ]
      return route.fulfill({ status: 201, json: { id: 'poll-1' } })
    }
  })
  const item = page.locator('#find-a-date')
  await item.getByLabel(/^Day/).fill(new Date((NOW + 5 * DAY) * 1000).toISOString().slice(0, 10))
  await item.getByLabel(/^Starts/).fill('19:00')
  await item.getByLabel(/^Ends/).fill('22:00')
  await item.getByRole('button', { name: 'Ask the party' }).click()
  await expect(item).toContainText('You’ve asked the party about 1 day.')
  expect(sent!.slots).toHaveLength(1)
  expect(sent!.slots[0]!.endsAt - sent!.slots[0]!.startsAt).toBe(3 * 3600)
  await expect(item.getByRole('link', { name: 'See the answers' })).toHaveAttribute(
    'href',
    '/campaigns/lantern-road/sessions#polls'
  )
})

test('after a Session 0, “Pick the next date” opens the date poll on the same page', async ({
  page
}) => {
  await open(page, '/campaigns/lantern-road', {
    'GET /homes/lantern-road': {
      asOf: NOW,
      home: {
        ...CAMPAIGN_HOME,
        listing: { ...CAMPAIGN_HOME.listing, state: 'FORMING' },
        canName: true,
        after: {
          sessionId: 's0',
          number: null,
          title: 'Session 0',
          startsAt: NOW - 2 * DAY,
          recap: null,
          url: '/campaigns/lantern-road/sessions#past-s0',
          writeUrl: null,
          dateUrl: '/campaigns/lantern-road#find-a-date',
          next: null
        }
      }
    }
  })
  await page.getByRole('link', { name: 'Pick the next date' }).click()
  await expect(page.locator('#find-a-date').getByLabel(/^Day/)).toBeVisible()
})

test('a survey’s answers have their own page, by question or by player', async ({ page }) => {
  await open(page, '/campaigns/lantern-road/surveys')
  await page.getByRole('link', { name: /Session Zero Checklist/ }).click()
  await expect(page).toHaveURL(/\/surveys\/sv-1$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Session Zero Checklist')
  await expect(page.locator('.campaign-tabs')).toHaveCount(0)
  await expect(page.locator('.choices li')).toHaveText([
    /Storybook1Ines/,
    /Eerie2Cleo, Bram/,
    /Grim0/
  ])
  await expect(page.getByText('Spiders, please.')).toBeVisible()
  await expect(page.locator('.halves-side')).toContainText('Nell')
  await page.getByRole('link', { name: 'Cleo' }).click()
  await expect(page.locator('.answers dd')).toHaveText(['Eerie', /Old inns/, 'Skipped'])
  await expect(page.getByText('Spiders, please.')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Everyone' })).not.toHaveAttribute('aria-current')
  await page.getByRole('link', { name: 'Everyone' }).click()
  await expect(page.getByText('Spiders, please.')).toBeVisible()
})
