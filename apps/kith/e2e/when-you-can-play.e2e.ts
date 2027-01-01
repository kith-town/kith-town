import { expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { DAY, me, NOW, plan, row, session, tables, upcoming, WEEK } from './lantern'
import { SIGNED_IN, standIn } from './stand-in'

/** The days people can usually play and the dates they are away: said on Account, read where their GM picks a date. */
test.use({ timezoneId: 'America/New_York' })

const iso = (unix: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(unix * 1000))
/** Noon in New York or an hour off it, that many days from now. */
const noon = (days: number) => Date.parse(`${iso(NOW + days * DAY)}T17:00:00Z`) / 1000
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()
const EVERY = [0, 1, 2, 3, 4, 5, 6]
const person = (name: string, over: object = {}) => ({
  id: name,
  name,
  days: EVERY,
  away: [],
  timezone: 'America/New_York',
  ...over
})
/** Nothing played yet. */
const RECORD = {
  ...{ sessions: [], members: [], note: '', polls: [], log: [] },
  schedule: { mostRescheduled: null, averageLeadSeconds: null, confirmed: 0 }
}

test('you tick your days and add when you’re away, and hear what you’re still down for', async ({
  page
}) => {
  let own: object = { days: [], away: [], timezone: null }
  const sent: object[] = []
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/email-reminders': { emailReminders: false, address: 'a@b.test', answered: true },
    'GET /agenda': { asOf: NOW, rows: [row(4, noon(7)), row(5, noon(21))] },
    'GET /me/availability': route => route.fulfill({ json: own }),
    'PUT /me/availability': route => {
      const { timezone, ...change } = route.request().postDataJSON()
      expect(timezone).toBe('America/New_York')
      sent.push(change)
      own = { ...own, ...change, timezone }
      return route.fulfill({ json: own })
    }
  })
  await page.goto('/account')
  const panel = page.locator('#can-play')
  await panel.getByLabel('Friday').check()
  await panel.getByLabel('Saturday').check()
  await expect.poll(() => sent).toEqual([{ days: [5] }, { days: [5, 6] }])

  await panel.getByRole('button', { name: 'Add dates' }).click()
  await expect(panel.getByText('Pick the first day.')).toBeVisible()
  await panel.getByLabel('First day away').fill(iso(noon(5)))
  await panel.getByLabel('Last day away').fill(iso(noon(4)))
  await expect(panel.getByText('Pick a last day after the first.')).toBeVisible()
  await panel.getByLabel('Last day away').fill(iso(noon(9)))
  await panel.getByRole('button', { name: 'Add dates' }).click()
  await expect(panel.getByRole('button', { name: /^Take off/ })).toHaveCount(1)
  expect(sent.at(-1)).toEqual({ away: [{ from: iso(noon(5)), until: iso(noon(9)) }] })
  await expect(panel.getByLabel('First day away')).toHaveValue('')

  // Being away answers nothing for them.
  await expect(panel.getByRole('status')).toContainText('still down as coming to this session')
  await expect(panel.getByRole('status')).toContainText('Session 4')
  await expect(panel.getByRole('status')).not.toContainText('Session 5')
  await panel.getByRole('button', { name: /^Take off/ }).click()
  await expect(panel.getByRole('status')).toHaveCount(0)
})

test('Find a date starts from the days that suit the party, and says who can’t', async ({
  page
}) => {
  const [good, bad] = [iso(noon(3)), iso(noon(4))]
  const listing = { ...CAMPAIGN_HOME.listing, state: 'FORMING', open: true, mine: null }
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': { tables: [{ ...tables.tables[0], id: 'lantern-road', state: 'FORMING' }] },
    'GET /homes/lantern-road': {
      asOf: NOW,
      home: { ...CAMPAIGN_HOME, listing, canEdit: true, canName: true }
    },
    'GET /campaigns/lantern-road/plan': { ...plan([]), id: 'lantern-road', state: 'FORMING' },
    'GET /campaigns/lantern-road/record': RECORD,
    'GET /campaigns/lantern-road/availability': {
      said: [
        person('Cleo', { days: [weekday(good)] }),
        person('Bram', { away: [{ from: bad, until: bad }] })
      ],
      quiet: ['Ines'],
      clashes: []
    }
  })
  await page.goto('/campaigns/lantern-road#find-a-date')
  const item = page.locator('#find-a-date')
  const offered = item.getByRole('button', { name: /suits everyone/ })
  await expect(offered).toHaveCount(4)
  await expect(item).toContainText('Ines hasn’t said when they can play.')
  await offered.first().click()
  await expect(item.getByLabel('Day', { exact: true })).toHaveValue(good)
  await offered.nth(1).click()
  await expect(item.getByLabel('Day', { exact: true })).toHaveCount(2)
  await offered.nth(1).click()
  await expect(item.getByLabel('Day', { exact: true })).toHaveCount(1)
  await item.getByLabel('Day', { exact: true }).fill(bad)
  await item.getByLabel(/^Starts/).fill('19:00')
  await expect(item).toContainText('Bram is away. Cleo can’t usually play that day.')
})

test('another date starts without the days somebody is away', async ({ page }) => {
  const [one, two] = [noon(8), noon(9)].map(startsAt => ({ startsAt, endsAt: startsAt + 14_400 }))
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/inbox': {
      items: [
        {
          kind: 'on-hold',
          id: 'on-hold:s4',
          at: NOW,
          circleId: 'a',
          table: { id: 'lantern', name: 'The Lantern Road' },
          session: { id: 's4', title: 'The Lantern Road — Session 4', startsAt: WEEK },
          out: ['Sam'],
          outKey: 'sam',
          tellsDiscord: false
        }
      ]
    },
    'GET /sessions/s4/days': { suggested: [one, two], minutes: 240, busy: [] },
    'GET /campaigns/lantern/availability': {
      said: [person('Bram', { away: [{ from: iso(noon(8)), until: iso(noon(8)) }] })],
      quiet: [],
      clashes: []
    }
  })
  await page.goto('/inbox')
  await page.getByRole('button', { name: 'Find another date' }).click()
  const days = page.getByRole('group', { name: 'Which days might work?' }).getByRole('checkbox')
  await expect(days).toHaveCount(2)
  await expect(days.first()).not.toBeChecked()
  await expect(days.last()).toBeChecked()
  await expect(page.getByText('Bram is away.')).toBeVisible()
})

test('a GM sees who is away for a session to come', async ({ page }) => {
  const rows = [row(4, WEEK, { role: 'gm' }), row(5, WEEK + 7 * DAY, { role: 'gm' })]
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /homes/lantern': {
      asOf: NOW,
      home: {
        ...CAMPAIGN_HOME,
        canEdit: true,
        canName: true,
        listing: { ...CAMPAIGN_HOME.listing, id: 'lantern' },
        upcoming: rows
      }
    },
    'GET /campaigns/lantern/plan': plan([upcoming(4, WEEK), upcoming(5, WEEK + 7 * DAY)]),
    'GET /campaigns/lantern/record': RECORD,
    'GET /sessions/s4/plan': session(4, WEEK),
    'GET /campaigns/lantern/availability': {
      said: [],
      quiet: [],
      clashes: [
        { sessionId: 's4', away: ['Cleo'] },
        { sessionId: 's5', away: ['Cleo', 'Bram'] }
      ]
    }
  })
  await page.goto('/campaigns/lantern/sessions')
  await expect(page.getByText('Cleo is away that day, with no answer yet.')).toBeVisible()
  await expect(page.locator('article.session-row')).toContainText('Cleo and Bram are away')
})
