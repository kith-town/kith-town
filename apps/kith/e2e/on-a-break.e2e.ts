import { expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { DAY, me, NOW, plan, session, tables, upcoming, WEEK } from './lantern'
import { SIGNED_IN, standIn } from './stand-in'

const dayOf = (at: number) => new Date(at * 1000).toISOString().slice(0, 10)
const BACK = dayOf(NOW + 21 * DAY)

/** What a GM is told before a campaign stops, and what its page offers those who may write on it. */
for (const [state, button, says] of [
  ['HIATUS', 'Take a break', '2 planned sessions come off everyone’s calendar until you bring it'],
  ['CONCLUDED', 'Conclude campaign', 'It can’t be started again.']
] as const)
  test(`${button} says what it does, and waits for a yes`, async ({ page }) => {
    let sent: unknown
    const running = {
      ...plan([upcoming(4, WEEK), upcoming(5, WEEK * 2)]),
      nextStates: ['HIATUS', 'CONCLUDED']
    }
    await standIn(page, {
      'GET /session': SIGNED_IN,
      'GET /me': me,
      'GET /me/tables': tables,
      'GET /campaigns/lantern/plan': running,
      'POST /campaigns/lantern/transition': route => {
        sent = route.request().postDataJSON()
        return route.fulfill({ json: { ok: true, membersAdded: 0, plan: { ...running, state } } })
      }
    })
    await page.goto('/campaigns/lantern/settings')
    await page.getByRole('button', { name: button }).click()
    const ask = page.locator('st-dialog[open]')
    await expect(ask).toContainText(says)
    // It has no Discord channel, so none is spoken of.
    await expect(ask).not.toContainText('Discord')
    expect(sent).toBeUndefined()
    await ask.getByRole('button', { name: button }).click()
    await expect.poll(() => sent).toEqual({ to: state })
  })

test('a break says which day it ends, and sends it', async ({ page }) => {
  let sent: unknown
  let on: object | undefined
  const running = { ...plan([upcoming(4, WEEK)]), nextStates: ['HIATUS', 'CONCLUDED'] }
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': route => route.fulfill({ json: on ?? running }),
    'POST /campaigns/lantern/transition': route => {
      sent = route.request().postDataJSON()
      on = { ...running, state: 'HIATUS', nextStates: ['RUNNING'], backOn: BACK }
      return route.fulfill({ json: { changed: true, membersAdded: 0, plan: on } })
    },
    'PUT /campaigns/lantern/back-on': route => {
      sent = route.request().postDataJSON()
      on = { ...on, backOn: null }
      return route.fulfill({ json: { plan: on } })
    }
  })
  await page.goto('/campaigns/lantern/settings')
  await page.getByLabel('Back on').fill(BACK)
  await page.getByRole('button', { name: 'Take a break' }).click()
  await page.locator('st-dialog[open]').getByRole('button', { name: 'Take a break' }).click()
  await expect.poll(() => sent).toEqual({ to: 'HIATUS', backOn: BACK })
  await expect(page.getByText('No sessions show until')).toBeVisible()
  await page.getByLabel('Back on').fill('')
  await page.getByRole('button', { name: 'Save date' }).click()
  await expect.poll(() => sent).toEqual({ backOn: null })
})

test('skipping dates names the sessions before it calls them off', async ({ page }) => {
  let sent: unknown
  const falling = [
    { sessionId: 's4', name: 'Session 4', startsAt: WEEK },
    { sessionId: null, name: 'Session 5', startsAt: WEEK * 2 - NOW }
  ]
  const running = plan([upcoming(4, WEEK)])
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': running,
    'GET /campaigns/lantern/skip': { sessions: falling },
    'POST /campaigns/lantern/skip': route => {
      sent = route.request().postDataJSON()
      return route.fulfill({ json: { off: falling, plan: plan([]) } })
    }
  })
  await page.goto('/campaigns/lantern/sessions')
  const range = { from: dayOf(WEEK), until: BACK }
  await page.getByRole('button', { name: 'Skip dates' }).click()
  await page.getByLabel('First day').fill(range.from)
  await page.getByLabel('Last day').fill(range.until)
  await page.getByRole('button', { name: 'Skip these dates' }).click()
  const ask = page.locator('st-dialog[open]')
  await expect(ask).toContainText('Session 4')
  await expect(ask).toContainText('Session 5')
  expect(sent).toBeUndefined()
  await ask.getByRole('button', { name: 'Call off 2 sessions' }).click()
  await expect.poll(() => sent).toEqual(range)
  await expect(page.getByText('2 sessions are called off.')).toBeVisible()
})

test('a session takes a note for the party', async ({ page }) => {
  let sent: unknown
  let note: string | null = null
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([upcoming(4, WEEK)]),
    'GET /sessions/s4/plan': route => route.fulfill({ json: session(4, WEEK, { note }) }),
    'PUT /sessions/s4/note': route => {
      sent = route.request().postDataJSON()
      note = 'Level up before Saturday'
      return route.fulfill({ json: { note } })
    }
  })
  await page.goto('/campaigns/lantern/sessions/s4')
  await page.getByRole('button', { name: 'Add a note' }).click()
  await expect(page.getByLabel('Note for the party')).toBeFocused()
  await page.getByLabel('Note for the party').fill('Level up before Saturday')
  await page.getByRole('button', { name: 'Save note' }).click()
  await expect.poll(() => sent).toEqual({ note: 'Level up before Saturday' })
  await expect(page.locator('.session-note')).toContainText('Level up before Saturday')
})

for (const canEdit of [true, false])
  test(`empty Links are left out${canEdit ? ', and its GM can add one' : ' for a player'}`, async ({
    page
  }) => {
    await standIn(page, {
      'GET /session': SIGNED_IN,
      'GET /me': me,
      'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, canEdit, canName: canEdit } }
    })
    await page.goto('/campaigns/lantern-road')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add a link' })).toHaveCount(canEdit ? 1 : 0)
    await expect(page.getByRole('heading', { name: 'Links', exact: true })).toHaveCount(0)
  })
