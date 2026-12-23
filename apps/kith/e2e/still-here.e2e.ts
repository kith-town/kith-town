import { expect, test, type Page } from '@playwright/test'
import { signOutPage } from '../src/console/sign-out-page'
import { CAMPAIGN_HOME } from './campaign-home'
import { me, plan, tables } from './lantern'
import { SIGNED_IN, failed, standIn } from './stand-in'

/** What somebody wrote and never saved is there on coming back, and says so. */
const HERE = 'Your unsaved changes are still here.'
const words = {
  tagline: 'Walk softly.',
  system: null,
  pitch: 'A road, a lamp.',
  heroUrl: null,
  logoUrl: null,
  soundUrl: null
}
const answers = (over: Parameters<typeof standIn>[1] = {}) => ({
  'GET /session': SIGNED_IN,
  'GET /me': me,
  'GET /me/tables': tables,
  'GET /me/inbox': { asOf: 0, items: [] },
  'GET /me/survey-templates': { templates: [] },
  'GET /campaigns/lantern/plan': plan([]),
  'GET /campaigns/lantern/words': words,
  'GET /campaigns/lantern/surveys': { players: 2, surveys: [] },
  'GET /homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME },
  'POST /homes/lantern-road/suggestions': { ok: true },
  ...over
})
const kept = (page: Page) =>
  page.evaluate(
    "[...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(k => k.startsWith('kith.draft:'))"
  )

for (const [what, path, label, before] of [
  ['pitch', '/tables/lantern/page', 'The pitch (Markdown)', 'A road, a lamp.'],
  ['campaign’s settings', '/tables/lantern/campaign', 'Name', 'The Lantern Road'],
  ['survey', '/tables/lantern/surveys', 'Question 1', ''],
  ['suggestion', '/games/lantern-road', 'Your suggestion', '']
] as const)
  test(`a ${what} not saved is there after a reload, until it is discarded`, async ({ page }) => {
    await standIn(page, answers())
    await page.goto(path)
    const field = page.getByRole('textbox', { name: label, exact: true })
    await expect(field).toHaveValue(before)
    await field.fill('Something new')
    await expect(page.getByText(HERE)).toHaveCount(0)
    await page.reload()
    await expect(field).toHaveValue('Something new')
    await expect(page.getByText(HERE)).toBeVisible()
    await page.getByRole('button', { name: 'Discard' }).click()
    await expect(field).toHaveValue(before)
    await expect(page.getByText(HERE)).toHaveCount(0)
    expect(await kept(page)).toEqual([])
    await page.reload()
    await expect(field).toHaveValue(before)
  })

test('a pitch left unsaved says when another was saved since', async ({ page }) => {
  await standIn(page, answers())
  await page.goto('/tables/lantern/page')
  await page.getByLabel('The pitch (Markdown)').fill('Mine')
  await standIn(page, answers({ 'GET /campaigns/lantern/words': { ...words, pitch: 'Theirs' } }))
  await page.reload()
  await expect(page.getByLabel('The pitch (Markdown)')).toHaveValue('Mine')
  await expect(page.getByText('Something else was saved since')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Something else was saved since')).toBeVisible()
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByLabel('The pitch (Markdown)')).toHaveValue('Theirs')
})

test('signing out in one tab takes away what is written in the others', async ({
  page,
  context
}) => {
  await standIn(page, answers())
  await page.goto('/games/lantern-road')
  const box = page.getByRole('textbox', { name: 'Your suggestion' })
  await box.fill('More lamps')
  const other = await context.newPage()
  await standIn(other, answers())
  await other.route('**/console/logout', route => route.fulfill({ json: { ok: true } }))
  await other.goto('/account')
  await other.getByRole('button', { name: 'Sign out' }).first().click()
  await expect(box).toHaveValue('')
  expect(await kept(page)).toEqual([])
})

test('a pitch another GM saved is said though the form opened from what was read before', async ({
  page
}) => {
  await page.clock.install()
  let pitch = words.pitch
  await standIn(
    page,
    answers({
      'GET /campaigns/lantern/words': route => route.fulfill({ json: { ...words, pitch } })
    })
  )
  await page.goto('/tables/lantern/page')
  await page.getByLabel('The pitch (Markdown)').fill('Mine')
  await page.getByRole('link', { name: 'Record', exact: true }).click()
  pitch = 'Theirs'
  await page.clock.fastForward(60_000)
  await page.getByRole('link', { name: 'Page', exact: true }).click()
  await expect(page.getByText('Something else was saved since')).toBeVisible()
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByLabel('The pitch (Markdown)')).toHaveValue('Theirs')
})

test('a suggestion stays in its own tab, and goes once it is sent', async ({ page, context }) => {
  await standIn(page, answers())
  await page.goto('/games/lantern-road')
  await page.getByLabel('Your suggestion').fill('More lamps')
  const other = await context.newPage()
  await standIn(other, answers())
  await other.goto('/games/lantern-road')
  await expect(other.getByLabel('Your suggestion')).toHaveValue('')
  await page.getByRole('button', { name: 'Leave a suggestion' }).click()
  await expect(page.getByText('It’s in the box')).toBeVisible()
  expect(await kept(page)).toEqual([])
})

test('a browser that blocks storage still shows a campaign’s page', async ({ page }) => {
  await page.addInitScript(
    "for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(window, name, { get() { throw new DOMException('blocked', 'SecurityError') } })"
  )
  await standIn(page, answers())
  await page.goto('/games/lantern-road')
  await page.getByRole('textbox', { name: 'Your suggestion' }).fill('More lamps')
  await expect(page.getByRole('button', { name: 'Leave a suggestion' })).toBeEnabled()
})

for (const sent of [true, false])
  test(`a survey left on its way is ${sent ? 'gone once it is sent' : 'there to send again when it fails'}`, async ({
    page
  }) => {
    let answer = () => {}
    const waiting = new Promise<void>(done => {
      answer = done
    })
    await standIn(
      page,
      answers({
        'POST /campaigns/lantern/surveys': async route => {
          await waiting
          return sent ? route.fulfill({ json: { players: 2, surveys: [] } }) : failed(route)
        }
      })
    )
    await page.goto('/tables/lantern/surveys')
    await page.getByLabel('Title').fill('Session zero')
    await page.getByLabel('Question 1', { exact: true }).fill('Lines?')
    await page.getByRole('button', { name: 'Send to 2 players' }).click()
    await page.getByRole('link', { name: 'Record', exact: true }).click()
    await page.getByRole('link', { name: 'Surveys', exact: true }).click()
    const send = page.getByRole('button', { name: 'Send to 2 players' })
    await expect(page.getByLabel('Title')).toHaveValue('Session zero')
    await expect(send).toBeDisabled()
    answer()
    if (sent) {
      await expect(page.getByLabel('Title')).toHaveValue('')
      expect(await kept(page)).toEqual([])
    } else {
      await expect(send).toBeEnabled()
      await expect(page.getByLabel('Title')).toHaveValue('Session zero')
    }
  })

test('a survey cut off by a reload is still there', async ({ page }) => {
  await standIn(page, answers({ 'POST /campaigns/lantern/surveys': () => {} }))
  await page.goto('/tables/lantern/surveys')
  await page.getByLabel('Title').fill('Session zero')
  await page.getByLabel('Question 1', { exact: true }).fill('Lines?')
  await page.getByRole('button', { name: 'Send to 2 players' }).click()
  await page.reload()
  await expect(page.getByLabel('Title')).toHaveValue('Session zero')
  await page.getByRole('button', { name: 'Discard' }).click()
  await page.reload()
  await expect(page.getByLabel('Title')).toHaveValue('')
})

test('a pitch saved after its tab was left isn’t offered again', async ({ page }) => {
  let pitch = words.pitch
  let answer = () => {}
  const waiting = new Promise<void>(done => {
    answer = done
  })
  await standIn(
    page,
    answers({
      'GET /campaigns/lantern/words': route => route.fulfill({ json: { ...words, pitch } }),
      // Kept without the line's end, as the server trims it.
      'PUT /campaigns/lantern/words': async route => {
        await waiting
        pitch = 'Mine'
        return route.fulfill({ json: { ...words, pitch } })
      }
    })
  )
  await page.goto('/tables/lantern/page')
  await page.getByLabel('The pitch (Markdown)').fill('Mine\n')
  await page.getByRole('button', { name: 'Save', exact: true }).first().click()
  await page.getByRole('link', { name: 'Record', exact: true }).click()
  const answered = page.waitForResponse('**/campaigns/lantern/words')
  answer()
  await answered
  await expect.poll(async () => ((await kept(page)) as string[]).length).toBe(0)
  await page.getByRole('link', { name: 'Page', exact: true }).click()
  await expect(page.getByLabel('The pitch (Markdown)')).toHaveValue('Mine')
  await expect(page.getByText(HERE)).toHaveCount(0)
})

test('signing out from a game site shows the words themselves', async ({ page }) => {
  await standIn(page, answers())
  await page.goto('/tables/lantern/page')
  await page.getByLabel('The pitch (Markdown)').fill('A new pitch')
  await page.goto('/tables/lantern/surveys')
  await page.getByLabel('Title').fill('Session zero')
  await page.getByLabel('Question 1', { exact: true }).fill('Lines?')
  await page.goto('/games/lantern-road')
  await page.getByRole('textbox', { name: 'Your suggestion' }).fill('More lamps')
  const person = SIGNED_IN.user.id
  const html = signOutPage({ site: 'A site', action: '/', stay: '/', sent: true, person })
  await page.route('**/leaving', route => route.fulfill({ contentType: 'text/html', body: html }))
  await page.goto('/leaving')
  const words = page.getByRole('textbox', { name: 'Writing not saved yet' })
  await expect(words).toHaveCount(3)
  const shown = await page.evaluate(
    "[...document.querySelectorAll('textarea')].map(box => box.value).sort()"
  )
  expect(shown).toEqual(['A new pitch', 'More lamps', 'Session zero\n\nLines?'])
})

test('a survey sent in one tab goes from another that had it', async ({ page, context }) => {
  await standIn(page, answers({ 'POST /campaigns/lantern/surveys': { players: 2, surveys: [] } }))
  await page.goto('/tables/lantern/surveys')
  await page.getByLabel('Title').fill('Session zero')
  await page.getByLabel('Question 1', { exact: true }).fill('Lines?')
  const other = await context.newPage()
  await standIn(other, answers())
  await other.goto('/tables/lantern/surveys')
  await expect(other.getByLabel('Title')).toHaveValue('Session zero')
  await page.getByRole('button', { name: 'Send to 2 players' }).click()
  await expect(other.getByLabel('Title')).toHaveValue('')
})

test('a pitch form opened while its save is on its way starts from what was saved', async ({
  page
}) => {
  let answer = () => {}
  const waiting = new Promise<void>(done => {
    answer = done
  })
  await standIn(
    page,
    answers({
      'PUT /campaigns/lantern/words': async route => {
        await waiting
        return route.fulfill({ json: { ...words, pitch: 'Mine' } })
      }
    })
  )
  await page.goto('/tables/lantern/page')
  const pitch = page.getByLabel('The pitch (Markdown)')
  await pitch.fill('Mine\n')
  await page.getByRole('button', { name: 'Save', exact: true }).first().click()
  await page.getByRole('link', { name: 'Record', exact: true }).click()
  await page.getByRole('link', { name: 'Page', exact: true }).click()
  await expect(page.getByText(HERE)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Discard' })).toBeDisabled()
  answer()
  await expect(page.getByText(HERE)).toHaveCount(0)
  await expect(pitch).toHaveValue('Mine')
  expect(await kept(page)).toEqual([])
})

test('a survey kept from a template rewritten since saves over nothing', async ({ page }) => {
  let prompt = 'Lines?'
  const template = () => ({
    id: 't1',
    builtIn: false,
    title: 'Session zero',
    questions: [{ prompt, kind: 'text' }]
  })
  await standIn(
    page,
    answers({
      'GET /me/survey-templates': route => route.fulfill({ json: { templates: [template()] } })
    })
  )
  await page.goto('/tables/lantern/surveys')
  await page.getByLabel('Start from').selectOption('t1')
  await page.getByLabel('Question 1', { exact: true }).fill('Lines and veils?')
  await page.reload()
  await expect(page.getByLabel('Start from')).toHaveValue('t1')
  await expect(page.getByRole('button', { name: 'Save changes to the template' })).toBeVisible()
  prompt = 'What are your lines?'
  await page.reload()
  await expect(page.getByLabel('Question 1', { exact: true })).toHaveValue('Lines and veils?')
  await expect(page.getByLabel('Start from')).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Save as a template' })).toBeVisible()
})
