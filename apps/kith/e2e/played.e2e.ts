import { type Route, expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { DAY, me, NOW, plan, session, tables } from './lantern'
import { SIGNED_IN, standIn } from './stand-in'

const seat = (userId: string, name: string, over: Record<string, unknown> = {}) => ({
  userId,
  name,
  intent: null,
  ghost: false,
  onRoster: true,
  excused: false,
  attended: true,
  corrected: false,
  note: null,
  ...over
})
const played = (over: Record<string, unknown> = {}) =>
  session(3, NOW - 2 * DAY, {
    state: 'PLAYED',
    roster: [
      seat('p-1', 'Cleo', { note: 'Late by an hour' }),
      seat('p-2', 'Sam', { intent: 'out', attended: false })
    ],
    can: {
      poll: false,
      lock: false,
      unlock: false,
      playWithout: false,
      change: false,
      cancel: false,
      restore: false,
      neverHappened: true,
      recap: true
    },
    ...over
  })
const log = { id: 7, author: 'person-1', authorName: 'Ada', body: 'The lamp went out.' }

test('who came is ticked on the session’s own page', async ({ page }) => {
  const said: unknown[] = []
  let sam = false
  let kit: boolean | null = null
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([]),
    'GET /sessions/s3/plan': route =>
      route.fulfill({
        json: played({
          roster: [
            seat('p-1', 'Cleo'),
            seat('p-2', 'Sam', { attended: sam, corrected: sam }),
            seat('p-3', 'Kit', { attended: kit })
          ]
        })
      }),
    'POST /sessions/s3/came': route => {
      const pressed = route.request().postDataJSON()
      said.push(pressed)
      if (pressed.userId === 'p-2') sam = pressed.came
      else kit = pressed.came
      return route.fulfill({ json: { came: pressed.came } })
    }
  })
  await page.goto('/campaigns/lantern/sessions/s3')
  const main = page.locator('main')
  await expect(main).toContainText('Who came')
  await expect(main).not.toContainText('Who’s coming')
  await expect(main).toContainText('This is a guess.')
  await expect(main).toContainText('1 came')
  await main.getByRole('checkbox', { name: 'Sam' }).check()
  await expect(main).toContainText('2 came')
  expect(said).toEqual([{ userId: 'p-2', came: true }])
  // Nothing was written down about Kit: absent is said, and can be taken back.
  await main.getByRole('button', { name: 'Didn’t come' }).click()
  await expect(main).not.toContainText('Not written down')
  await main.getByRole('button', { name: 'Clear mark' }).click()
  await expect(main).toContainText('Not written down')
  expect(said.slice(1)).toEqual([
    { userId: 'p-3', came: false },
    { userId: 'p-3', came: null }
  ])
})

test('a recap is written on the session’s page, kept while unsaved, and put right', async ({
  page
}) => {
  // A player's own doesn't stand for the GM's.
  const theirs = {
    ...log,
    id: 9,
    body: 'I dropped it.',
    createdAt: NOW,
    mine: false,
    byPlayer: true
  }
  let logs: object[] = [theirs]
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([]),
    'GET /sessions/s3/plan': route => route.fulfill({ json: played({ logs }) }),
    'POST /sessions/s3/recap': route => {
      logs = [theirs, { ...log, ...route.request().postDataJSON(), createdAt: NOW, mine: true }]
      return route.fulfill({ status: 201, json: { body: log.body } })
    },
    'PUT /sessions/s3/recap/7': route => {
      logs = [theirs, { ...log, ...route.request().postDataJSON(), createdAt: NOW, mine: true }]
      return route.fulfill({ json: { body: 'x' } })
    }
  })
  await page.goto('/campaigns/lantern/sessions/s3')
  const main = page.locator('main')
  await main.getByRole('button', { name: 'Write the recap' }).click()
  await main.getByLabel('What happened').fill('The lamp went out.')
  await page.reload()
  await main.getByRole('button', { name: 'Write the recap' }).click()
  await expect(main.getByLabel('What happened')).toHaveValue('The lamp went out.')
  await main.getByRole('button', { name: 'Save the recap' }).click()
  await expect(main.getByLabel('What happened')).toHaveCount(0)
  await expect(main).toContainText('The lamp went out.')
  await main.getByRole('button', { name: 'Edit recap' }).click()
  await expect(main).toContainText('If it’s already up in Discord, it stays there as it was.')
  await main.getByLabel('What happened').fill('The lamp stayed lit.')
  await main.getByRole('button', { name: 'Save the change' }).click()
  await expect(main).toContainText('The lamp stayed lit.')
  await main.getByRole('button', { name: 'Add another recap' }).click()
  await expect(main.getByLabel('What happened')).toHaveValue('')
})

test('the Inbox takes “no recap” for an answer', async ({ page }) => {
  let none = false
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': { asOf: NOW, rows: [] },
    'GET /me/inbox': route =>
      route.fulfill({
        json: {
          items: none
            ? []
            : [
                {
                  kind: 'recap',
                  id: 'recap:s3',
                  at: NOW - DAY,
                  circleId: 'a',
                  table: { id: 'lantern', name: 'The Lantern Road' },
                  session: { id: 's3', title: 'Session 3', startsAt: NOW - 2 * DAY },
                  dateUrl: '/campaigns/lantern/sessions#add-session'
                }
              ]
        }
      }),
    'PUT /sessions/s3/no-recap': route => {
      none = true
      return route.fulfill({ json: { asked: false } })
    }
  })
  await page.goto('/inbox')
  const main = page.locator('main')
  await expect(main.getByRole('button', { name: 'Write the recap' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'Pick the next date' })).toHaveAttribute(
    'href',
    '/campaigns/lantern/sessions#add-session'
  )
  await main.getByRole('button', { name: 'No recap for this one' }).click()
  await expect(main).toContainText('No recap for Session 3.')
  await expect(main.getByRole('button', { name: 'Write the recap' })).toHaveCount(0)
})

test('the GM is asked for the recap and the next date on the campaign’s page', async ({ page }) => {
  const at = new URL(test.info().project.use.baseURL ?? 'http://localhost').origin
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /homes/lantern-road': {
      asOf: NOW,
      home: {
        ...CAMPAIGN_HOME,
        canName: true,
        after: {
          sessionId: 's3',
          number: 3,
          title: null,
          startsAt: NOW - 2 * DAY,
          recap: null,
          url: `${at}/campaigns/lantern-road/sessions#past-s3`,
          writeUrl: `${at}/campaigns/lantern-road/sessions/s3`,
          dateUrl: `${at}/campaigns/lantern-road/sessions#add-session`,
          next: null
        }
      }
    }
  })
  await page.goto('/campaigns/lantern-road')
  const card = page.getByRole('region', { name: /^You played/ })
  await expect(card.getByRole('link', { name: 'Pick the next date' })).toBeVisible()
  await card.getByRole('link', { name: 'Write the recap' }).click()
  await expect(page).toHaveURL(/\/sessions\/s3$/)
})

test('players read a recap under its past session', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /homes/lantern-road': {
      asOf: NOW,
      home: {
        ...CAMPAIGN_HOME,
        past: [
          {
            sessionId: 's3',
            number: 3,
            startsAt: NOW - 2 * DAY,
            title: null,
            recaps: [
              {
                id: 1,
                author: { id: 'gm-1', name: 'Rowan', avatarUrl: null },
                body: 'The lamp went out.',
                writtenAt: NOW - DAY,
                byPlayer: false,
                mine: false
              }
            ],
            mayRecap: true
          },
          {
            sessionId: 's2',
            number: 2,
            startsAt: NOW - 9 * DAY,
            title: 'Oil',
            recaps: [],
            mayRecap: false
          }
        ]
      }
    }
  })
  await page.goto('/campaigns/lantern-road/sessions')
  const past = page.locator('#past')
  await expect(past).toContainText('Session 3')
  await expect(past).not.toContainText('No name yet')
  await expect(past).not.toContainText('The lamp went out.')
  await expect(past.getByRole('button', { name: 'Read the recap' })).toHaveCount(1)
  await past.getByRole('button', { name: 'Read the recap' }).click()
  await expect(past).toContainText('The lamp went out.')
  await past.getByRole('button', { name: 'Close the recap' }).click()
  await expect(past).not.toContainText('The lamp went out.')
})

test('a player adds their own recap under the GM’s, and puts it right', async ({ page }) => {
  const recap = (id: number, name: string, body: string, mine: boolean) => ({
    id,
    author: { id: mine ? 'person-1' : 'gm-1', name, avatarUrl: null },
    body,
    writtenAt: NOW - DAY,
    byPlayer: mine,
    mine
  })
  const recaps = [recap(1, 'Rowan', 'The lamp went out.', false)]
  const keep = (route: Route) => {
    const { body } = route.request().postDataJSON() as { body: string }
    recaps.splice(1, 1, recap(2, 'Ada', body, true))
    return route.fulfill({ json: { body } })
  }
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /homes/lantern-road/wiki': { pages: [], mayRun: false, namesakes: [] },
    'GET /homes/lantern-road': route =>
      route.fulfill({
        json: {
          asOf: NOW,
          home: {
            ...CAMPAIGN_HOME,
            past: [
              {
                sessionId: 's3',
                number: 3,
                startsAt: NOW - 2 * DAY,
                title: null,
                recaps,
                mayRecap: recaps.length === 1
              }
            ]
          }
        }
      }),
    'POST /sessions/s3/recap': keep,
    'PUT /sessions/s3/recap/2': keep
  })
  await page.goto('/campaigns/lantern-road/sessions')
  const past = page.locator('#past')
  await past.getByRole('button', { name: 'Add your recap' }).click()
  await page.getByLabel('What happened').fill('I dropped the lamp.')
  await page.getByRole('button', { name: 'Save the recap' }).click()
  await expect(past.locator('.past-recap p')).toHaveText([
    'The lamp went out.',
    'I dropped the lamp.'
  ])
  await expect(past.getByRole('button', { name: 'Add your recap' })).toHaveCount(0)
  await expect(past.getByRole('button', { name: 'Edit your recap' })).toHaveCount(1)
  await past.getByRole('button', { name: 'Edit your recap' }).click()
  await page.getByLabel('What happened').fill('The lamp dropped itself.')
  await page.getByRole('button', { name: 'Save the change' }).click()
  await expect(past).toContainText('The lamp dropped itself.')
})
