import { expect, test } from '@playwright/test'
import { SIGNED_IN, standIn } from './stand-in'

/** A session on hold, called off and back on: what its GM can do, and what everybody reads. */
const DAY = 86_400
const NOW = Math.floor(Date.now() / 1000)
const WEEK = NOW + 7 * DAY
const me = {
  user: SIGNED_IN.user,
  circles: [{ id: 'a', name: 'The Attic', slug: 'a', role: 'member', timezone: 'Europe/London' }]
}

const row = (number: number, startsAt: number, over: Record<string, unknown> = {}) => ({
  sessionId: `s${number}`,
  title: `The Lantern Road — Session ${number}`,
  startsAt,
  endsAt: startsAt + 14_400,
  day: new Date(startsAt * 1000).toISOString().slice(0, 10),
  dayLabel: '',
  state: 'SCHEDULED',
  location: null,
  campaignId: 'lantern',
  campaignName: 'The Lantern Road',
  rosterSize: 4,
  tally: { in: 0, out: 0, maybe: 0, noReply: 4 },
  inJeopardy: false,
  moving: false,
  mine: true,
  canAnswer: true,
  ghost: false,
  myIntent: null,
  circleId: 'a',
  role: 'player',
  quorum: {
    rule: 'unanimous',
    required: null,
    saidIn: 0,
    saidOut: 0,
    roster: 4,
    met: true,
    confirmed: false,
    state: 'SCHEDULED',
    slipped: false
  },
  ...over
})
const held = {
  state: 'JEOPARDY',
  inJeopardy: true,
  quorum: { ...row(4, WEEK).quorum, met: false, saidOut: 1 }
}

for (const [name, over, says] of [
  ['a player', {}, 'Somebody can’t make it, so it’s on hold while the GM decides'],
  ['whoever is out', { myIntent: 'out' }, 'You can’t make it. Your GM decides.'],
  ['whoever is played without', { myIntent: 'out', excused: true }, 'Somebody can’t make it'],
  ['a player, with a poll open', { moving: true }, 'on hold while the table picks another date']
] as const) {
  test(`on hold, ${name} reads what happens next`, async ({ page }) => {
    await standIn(page, {
      'GET /session': SIGNED_IN,
      'GET /me': me,
      'GET /agenda': { asOf: NOW, rows: [row(4, WEEK, { ...held, ...over })] }
    })
    await page.goto('/agenda')
    const only = page.locator('article.panel-row')
    await expect(only).toContainText(says)
    await expect(only).toContainText('On hold')
  })
}

test('a home page leads with the next session that is on, under the one called off', async ({
  page
}) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': { tables: [] },
    'GET /agenda': {
      asOf: NOW,
      rows: [row(4, WEEK, { state: 'CANCELLED' }), row(5, WEEK + 7 * DAY)]
    }
  })
  await page.goto('/')
  await expect(page.locator('main')).toContainText(/Session 4, .+, is called off\./)
  await expect(page.locator('main')).not.toContainText('Nothing else on the calendar')
  await expect(page.locator('main')).toContainText('Session 5')
})

test('a day called off and played after all is only shown as played, once', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': { tables: [] },
    'GET /agenda': { asOf: NOW, rows: [row(4, WEEK, { state: 'CANCELLED' }), row(5, WEEK)] }
  })
  await page.goto('/')
  await expect(page.locator('main')).toContainText('Session 5')
  await expect(page.locator('main')).not.toContainText('called off')
  await expect(page.locator('main')).not.toContainText('After that')
})

const session = (number: number, startsAt: number, over: Record<string, unknown> = {}) => ({
  sessionId: `s${number}`,
  title: `The Lantern Road — Session ${number}`,
  name: `Session ${number}`,
  startsAt,
  endsAt: startsAt + 14_400,
  state: 'SCHEDULED',
  location: null,
  campaignId: 'lantern',
  quorum: { ...row(number, startsAt).quorum },
  roster: [
    {
      userId: 'p-1',
      name: 'Cleo',
      intent: null,
      ghost: false,
      onRoster: true,
      attended: null,
      corrected: false,
      note: null
    }
  ],
  threadUrl: null,
  eventUrl: null,
  sync: { state: 'synced', syncedAt: null, lastError: null },
  logs: [],
  can: {
    poll: true,
    lock: true,
    playWithout: false,
    cancel: true,
    restore: false,
    neverHappened: false
  },
  tellsDiscord: true,
  outKey: 'k',
  openPollIds: [],
  ...over
})
const upcoming = (number: number, startsAt: number) => ({
  sessionId: `s${number}`,
  title: `The Lantern Road — Session ${number}`,
  startsAt,
  endsAt: startsAt + 14_400,
  state: 'SCHEDULED',
  inJeopardy: false
})
const plan = (sessions: object[], calledOff: object[] = []) => ({
  id: 'lantern',
  circleId: 'a',
  name: 'The Lantern Road',
  kind: 'run',
  state: 'RUNNING',
  nextStates: [],
  gameId: null,
  gameName: null,
  quorum: null,
  capacity: null,
  maxSessions: null,
  firstSessionNumber: 1,
  remaining: null,
  cadence: { anchor: null, intervalWeeks: null, stated: false },
  usualMinutes: 240,
  timezone: null,
  circleTimezone: 'Europe/London',
  autoResolvePolls: false,
  dayOfHour: null,
  circleDayOfHour: 9,
  playerDms: false,
  publicFeed: null,
  locationType: 'external',
  colour: null,
  discordChannelId: null,
  discordRoleId: null,
  discordVoiceChannelId: null,
  channelUrl: null,
  staging: false,
  runsCircle: false,
  games: [],
  upcoming: sessions,
  calledOff,
  upcomingNote: null
})
const tables = {
  tables: [{ id: 'lantern', circleId: 'a', name: 'The Lantern Road', state: 'RUNNING', role: 'gm' }]
}

test('calling the next session off says what comes after it, and lists it to put back', async ({
  page
}) => {
  let off = false
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': route =>
      route.fulfill({
        json: off
          ? plan([upcoming(5, WEEK + 7 * DAY)], [upcoming(4, WEEK)])
          : plan([upcoming(4, WEEK), upcoming(5, WEEK + 7 * DAY)])
      }),
    'GET /sessions/s4/plan': session(4, WEEK),
    'GET /sessions/s5/plan': session(5, WEEK + 7 * DAY),
    'POST /sessions/s4/cancel': route => {
      off = true
      return route.fulfill({ json: { outcome: 'cancelled' } })
    }
  })
  await page.goto('/tables/lantern')
  await page.getByRole('button', { name: 'Call it off' }).click()
  const ask = page.locator('st-confirm[open]')
  await expect(ask).toContainText(/Call off Session 4, .+\?/)
  await ask.getByRole('button', { name: 'Call it off' }).click()
  const said = page.locator('main').getByRole('status').filter({ hasText: 'is called off' })
  await expect(said).toContainText(
    /Session 4 is called off\. The table will be told in Discord\. Next up: Session 5, .+\./
  )
  await expect(said).toBeFocused()
  await expect(page.locator('.plan-list li').filter({ hasText: 'Called off' })).toContainText(
    'Session 4'
  )
})

test('one held up by somebody can be played without them', async ({ page }) => {
  let on = false
  const cleo = { ...session(4, WEEK).roster[0], intent: 'out' }
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([upcoming(4, WEEK)]),
    'GET /sessions/s4/plan': route =>
      route.fulfill({
        json: session(4, WEEK, {
          roster: [cleo],
          ...(on
            ? { state: 'CONFIRMED' }
            : {
                state: 'JEOPARDY',
                quorum: { ...row(4, WEEK).quorum, met: false, saidOut: 1 },
                can: { ...session(4, WEEK).can, lock: false, playWithout: true }
              })
        })
      }),
    'POST /sessions/s4/play': route => {
      on = true
      return route.fulfill({ json: { outcome: 'playing' } })
    }
  })
  await page.goto('/tables/lantern/sessions/s4')
  await expect(page.locator('main')).toContainText(
    'Cleo can’t make it, so it’s on hold until you decide.'
  )
  await expect(page.getByRole('button', { name: 'Lock it' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Play without them' }).click()
  const ask = page.locator('st-confirm[open]')
  await expect(ask).toContainText('Play without Cleo?')
  await expect(ask).toContainText('The table is told Session 4 is on.')
  await ask.getByRole('button', { name: 'Play without them' }).click()
  await expect(page.locator('main')).toContainText('It’s on without Cleo.')
})

test('one whose player came back in while a date poll is open can be played as planned', async ({
  page
}) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([upcoming(4, WEEK)]),
    'GET /sessions/s4/plan': session(4, WEEK, {
      state: 'JEOPARDY',
      openPollIds: ['poll-1'],
      can: { ...session(4, WEEK).can, poll: false, playWithout: true }
    })
  })
  await page.goto('/tables/lantern/sessions/s4')
  await page.getByRole('button', { name: 'Play as planned' }).click()
  const ask = page.locator('st-confirm[open]')
  await expect(ask).toContainText('Play it as planned?')
  await expect(ask).toContainText('The date poll closes. The table is told Session 4 is on.')
})

test('the Inbox asks a GM all three ways out', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': { asOf: NOW, rows: [] },
    'GET /me/inbox': {
      items: [
        {
          kind: 'on-hold',
          id: 'on-hold:s4',
          at: NOW,
          session: {
            id: 's4',
            title: 'The Lantern Road — Session 4',
            startsAt: WEEK
          },
          circleId: 'a',
          table: { id: 'lantern', name: 'The Lantern Road' },
          out: ['Cleo', 'Sam'],
          outKey: 'k',
          saidIn: 0,
          roster: 4
        }
      ]
    }
  })
  await page.goto('/inbox')
  await expect(page.locator('main')).toContainText('Cleo and Sam can’t make')
  for (const name of ['Play without them', 'Find another date', 'Call it off'])
    await expect(page.locator('main').getByRole('button', { name })).toBeVisible()
  await page.locator('main').getByRole('button', { name: 'Play without them' }).click()
  await expect(page.getByRole('dialog')).toContainText('Play without Cleo and Sam?')
})
