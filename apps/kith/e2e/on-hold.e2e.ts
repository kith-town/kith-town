import { expect, test } from '@playwright/test'
import { SIGNED_IN, standIn } from './stand-in'
import { DAY, me, NOW, plan, row, session, tables, upcoming, WEEK } from './lantern'

/** A session on hold, called off and back on: what its GM can do, and what everybody reads. */
const held = {
  state: 'JEOPARDY',
  inJeopardy: true,
  quorum: { ...row(4, WEEK).quorum, met: false, saidOut: 1 }
}

for (const [name, over, says] of [
  ['a player', {}, 'On hold until the GM decides.'],
  ['whoever is out', { myIntent: 'out' }, 'Your GM knows, and will decide.'],
  [
    'whoever is played without',
    { myIntent: 'out', excused: true },
    'On hold until the GM decides.'
  ],
  ['a player, with a poll open', { moving: true }, 'on hold while the party picks another date']
] as const) {
  test(`on hold, ${name} reads what happens next`, async ({ page }) => {
    await standIn(page, {
      'GET /session': SIGNED_IN,
      'GET /me': me,
      'GET /me/tables': { tables: [] },
      'GET /agenda': { asOf: NOW, rows: [row(4, WEEK, { ...held, ...over })] }
    })
    await page.goto('/')
    const next = page.locator('.next-session')
    await expect(next.getByText(says).filter({ visible: true })).toBeVisible()
    await expect(next).toContainText('On hold')
    // Its row in the Agenda is marked, and says no more than who.
    await page.goto('/agenda')
    const only = page.locator('.halves-main article.session-row')
    await expect(only).toContainText('On hold')
    await expect(only).toContainText('can’t make it')
    await expect(only).not.toContainText('decide')
  })
}

test('on Home, a GM decides a session on hold there and then', async ({ page }) => {
  let played = false
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /agenda': { asOf: NOW, rows: [row(4, WEEK, { ...held, role: 'gm', canAnswer: false })] },
    'GET /sessions/s4/plan': session(4, WEEK, {
      state: 'JEOPARDY',
      roster: [{ ...session(4, WEEK).roster[0], intent: 'out' }],
      can: { ...session(4, WEEK).can, playWithout: true }
    }),
    'POST /sessions/s4/play': route => {
      played = true
      return route.fulfill({ json: {} })
    }
  })
  await page.goto('/')
  const next = page.locator('.next-session')
  for (const name of ['Change the date', 'Call it off'])
    await expect(next.getByRole('button', { name })).toBeVisible()
  await next.getByRole('button', { name: 'Play without them' }).click()
  await page.locator('st-confirm[open]').getByRole('button', { name: 'Play without them' }).click()
  await expect.poll(() => played).toBe(true)
})

test('out while a date poll is open claims no hold on one that is still on', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': { tables: [] },
    'GET /agenda': {
      asOf: NOW,
      rows: [
        row(4, WEEK, {
          myIntent: 'out',
          moving: true,
          quorum: { ...row(4, WEEK).quorum, saidOut: 1 }
        })
      ]
    }
  })
  await page.goto('/')
  const next = page.locator('.next-session')
  await expect(next.getByText('The party is picking another date.')).toBeVisible()
  await expect(next).not.toContainText(/on hold/i)
})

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
  await expect(page.locator('main')).toContainText(
    /Session 4 of The Lantern Road, .+, is called off\./
  )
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
  await expect(page.locator('main')).not.toContainText('Upcoming sessions')
})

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
  await page.goto('/campaigns/lantern/sessions')
  await page.getByRole('button', { name: 'Call off session' }).click()
  const ask = page.locator('st-confirm[open]')
  await expect(ask).toContainText(/Call off Session 4, .+\?/)
  await expect(ask).toContainText('put it back')
  await expect(ask.getByRole('button', { name: 'Keep session' })).toBeVisible()
  await ask.getByRole('button', { name: 'Call off session' }).click()
  const said = page.locator('main').getByRole('status').filter({ hasText: 'is called off' })
  await expect(said).toContainText(
    /Session 4 is called off\. The party will be told in Discord\. Next up: Session 5, .+\./
  )
  await expect(said).toBeFocused()
  await expect(page.locator('.session-row').filter({ hasText: 'Called off' })).toContainText(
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
  await page.goto('/campaigns/lantern/sessions/s4')
  await expect(page.locator('main')).toContainText(
    'Cleo can’t make it, so it’s on hold until you decide.'
  )
  await expect(page.getByRole('button', { name: 'Lock it' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Play without them' }).click()
  const ask = page.locator('st-confirm[open]')
  await expect(ask).toContainText('Play without Cleo?')
  await expect(ask).toContainText('The party is told Session 4 is on.')
  await ask.getByRole('button', { name: 'Play without them' }).click()
  await expect(page.locator('main')).toContainText('It’s on without Cleo.')
})

test('its date poll can be stopped, and it stays where it is', async ({ page }) => {
  let settled: { dateId: string | null } | undefined
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([upcoming(4, WEEK)]),
    'GET /sessions/s4/plan': route =>
      route.fulfill({ json: session(4, WEEK, { openPollIds: settled ? [] : ['poll-1'] }) }),
    'POST /polls/poll-1/settle': route => {
      settled = route.request().postDataJSON()
      return route.fulfill({ json: { outcome: 'kept' } })
    }
  })
  await page.goto('/campaigns/lantern/sessions/s4')
  await page.getByRole('button', { name: 'Stop this poll' }).click()
  const ask = page.locator('st-confirm[open]')
  await expect(ask).toContainText(/Session 4 stays on .+\./)
  await ask.getByRole('button', { name: 'Stop this poll' }).click()
  await expect(page.getByRole('button', { name: 'Stop this poll' })).toHaveCount(0)
  expect(settled).toEqual({ dateId: null })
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
  await page.goto('/campaigns/lantern/sessions/s4')
  await page.getByRole('button', { name: 'Play as planned' }).click()
  const ask = page.locator('st-confirm[open]')
  await expect(ask).toContainText('Play Session 4 as planned?')
  await expect(ask).toContainText('The date poll closes. The party is told Session 4 is on.')
})

const waiting = {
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

test('the Inbox asks a GM all three ways out', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': { asOf: NOW, rows: [] },
    'GET /me/inbox': { items: [waiting] }
  })
  await page.goto('/inbox')
  await expect(page.locator('main')).toContainText('Cleo and Sam can’t make')
  for (const name of ['Play without them', 'Find another date', 'Call off session'])
    await expect(page.locator('main').getByRole('button', { name })).toBeVisible()
  await page.locator('main').getByRole('button', { name: 'Play without them' }).click()
  await expect(page.getByRole('dialog')).toContainText('Play without Cleo and Sam?')
})

test('the Inbox asks the table about the days its GM picks', async ({ page }) => {
  let asked: { choice: string; slots: { startsAt: number }[] } | undefined
  const offered = [WEEK + DAY, WEEK + 2 * DAY].map(startsAt => ({
    startsAt,
    endsAt: startsAt + 3 * 3600
  }))
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': { asOf: NOW, rows: [] },
    'GET /me/inbox': route => route.fulfill({ json: { items: asked ? [] : [waiting] } }),
    'GET /sessions/s4/days': {
      suggested: offered,
      minutes: 180,
      busy: [{ name: 'Salt and Ember', runs: true, ...offered[0] }]
    },
    'POST /sessions/s4/gm-call': route => {
      asked = route.request().postDataJSON()
      return route.fulfill({ json: { outcome: 'asking', message: 'The table is asked.' } })
    }
  })
  await page.goto('/inbox')
  const main = page.locator('main')
  await main.getByRole('button', { name: 'Find another date' }).click()
  const days = main.getByRole('checkbox')
  await expect(days).toHaveCount(2)
  await expect(main).toContainText('You run Salt and Ember that night')
  await days.first().uncheck()
  await main.getByRole('button', { name: 'Add a day' }).click()
  await main.getByRole('button', { name: 'Ask the party' }).click()
  await expect(main).toContainText('Pick a day to ask about.')
  await expect(main.getByLabel('Day', { exact: true })).toBeFocused()
  expect(asked).toBeUndefined()
  await main.getByRole('button', { name: 'Take off' }).click()
  await main.getByRole('button', { name: 'Ask the party' }).click()
  await expect(main).toContainText('The table is asked.')
  expect(asked?.choice).toBe('move')
  expect(asked?.slots.map(slot => slot.startsAt)).toEqual([WEEK + 2 * DAY])
})
