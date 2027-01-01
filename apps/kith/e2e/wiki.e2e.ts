import { type Route, expect, test } from '@playwright/test'
import { axeScan } from 'jrvs-works-ci/playwright/axe'
import { CAMPAIGN_HOME } from './campaign-home'
import { SIGNED_IN, standIn } from './stand-in'
import { wikiList, wikiPage } from './wiki-pages'

/** A campaign's Wiki tab: its list, a page, what links between them, and what only its GM is shown. */
const WIKI = '/campaigns/lantern-road/wiki'
const AT = '/homes/lantern-road/wiki'
const oda = wikiPage({
  summary: 'Keeps the well',
  body: 'She fears [[The Tollkeeper|him]], not [[Nobody yet]]. Runs [[cinder halt|the Halt]].',
  mentions: [
    { in: 'recap', sessionId: 's1', title: 'Session 1', quote: 'Oda let us in.' },
    { in: 'page', slug: 'halt', title: 'Cinder Halt', kind: 'place', hidden: false }
  ]
})
const halt = wikiPage({ slug: 'halt', title: 'Cinder Halt', kind: 'place' })
const toll = wikiPage({ slug: 'toll', title: 'The Tollkeeper', hidden: true })
const base = {
  'GET /session': SIGNED_IN,
  'GET /homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME },
  'GET /homes/lantern-road/conduct': { campaign: null, gms: [] }
}

test('a player finds a page by its kind, by a search, and by a link', async ({ page }) => {
  await standIn(page, {
    ...base,
    [`GET ${AT}`]: (route: Route) => {
      const q = new URL(route.request().url()).searchParams.get('q')
      return route.fulfill({ json: wikiList(q ? [oda] : [halt, oda]) })
    },
    [`GET ${AT}/oda`]: oda,
    [`GET ${AT}/halt`]: halt
  })
  await page.goto(WIKI)
  const main = page.locator('.halves-main')
  const side = page.getByRole('navigation', { name: 'Wiki', exact: true })
  await expect(main.getByRole('heading', { level: 2 })).toHaveText(['Wiki', 'NPCs', 'Places'])
  await side.getByRole('link', { name: 'Places' }).click()
  await expect(main.locator('.wiki-rows a')).toHaveText([/Cinder Halt/])
  await expect(side.locator('[aria-current]')).toHaveText(['Places 1'])
  await side.getByRole('link', { name: 'All pages' }).click()
  await page.getByLabel('Search the wiki').fill('well')
  await expect(main.locator('.wiki-rows a')).toHaveText([/Oda Marrow/])
  await expect(page.getByLabel('Search the wiki')).toBeFocused()
  await main.getByRole('link', { name: /Oda Marrow/ }).click()
  await expect(page).toHaveTitle('Oda Marrow, The Lantern Road · Kith.town')
  // Neither a page that isn't there nor one they can't see leads anywhere, or says which it is.
  await expect(main.locator('.wiki-page a')).toHaveText(['the Halt'])
  await expect(main.locator('.wiki-page')).toContainText('She fears him, not Nobody yet.')
  await expect(page.getByRole('link', { name: 'Session 1 recap' })).toHaveAttribute(
    'href',
    /sessions#past-s1$/
  )
  await main.locator('.wiki-page a').click()
  await expect(main.getByRole('heading', { name: 'Cinder Halt' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hide from players' })).toHaveCount(0)
})

test('typing [[ links a page, or adds one, from the keyboard', async ({ page }) => {
  const added: object[] = []
  const saved: { body?: string }[] = []
  await standIn(page, {
    ...base,
    [`GET ${AT}`]: wikiList([halt, oda]),
    [`GET ${AT}/oda`]: { ...oda, body: '' },
    [`POST ${AT}`]: (route: Route) => {
      added.push(route.request().postDataJSON())
      return route.fulfill({ status: 201, json: { slug: 'new' } })
    },
    [`PUT ${AT}/oda`]: (route: Route) => {
      saved.push(route.request().postDataJSON())
      return route.fulfill({ json: { slug: 'oda' } })
    }
  })
  await page.goto(`${WIKI}/oda`)
  await page.getByRole('button', { name: 'Edit' }).click()
  const body = page.getByLabel('Page', { exact: true })
  await body.focus()
  await page.keyboard.type('Runs [[hal')
  await expect(page.getByRole('listbox').locator('[role=option]')).toHaveText([
    /Cinder Halt/,
    '+ New page “hal”'
  ])
  await page.keyboard.press('Enter')
  await expect(body).toHaveValue('Runs [[Cinder Halt]]')
  await page.keyboard.type(' with [[Joss')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('listbox', { name: 'What is Joss?' })).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(body).toHaveValue('Runs [[Cinder Halt]] with [[Joss]]')
  expect(added).toMatchObject([{ title: 'Joss', kind: 'place' }])
  // A link already there is changed whole, and keeps its own words.
  await body.fill('[[Cinxx|the Halt]] by')
  await body.press('Home')
  for (let at = 0; at < 5; at++) await body.press('ArrowRight')
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(body).toHaveValue('[[Cinder Halt|the Halt]] by')
  await body.fill('Runs [[Cinder Halt]] with [[Joss]]')
  await page.keyboard.type(' and [[x')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(body).toBeFocused()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.wiki-page')).toBeVisible()
  expect(saved[0]?.body).toBe('Runs [[Cinder Halt]] with [[Joss]] and [[x')
  // What is the GM's to say is never sent for them.
  expect(saved[0]).not.toHaveProperty('hidden')
  expect(saved[0]).not.toHaveProperty('gmNotes')
})

test('its GM sees what is hidden, keeps notes, and hides a page', async ({ page }) => {
  const mine = { ...oda, gmNotes: 'She lies.', notesVersion: 'n1', mayRun: true }
  await standIn(page, {
    ...base,
    [`GET ${AT}`]: wikiList([halt, mine, toll], true, [
      { title: 'The Tollkeeper', hidden: 'toll', shown: 'toll-2' }
    ]),
    [`GET ${AT}/oda`]: (route: Route) => route.fulfill({ json: mine }),
    [`PUT ${AT}/oda/hidden`]: (route: Route) => {
      Object.assign(mine, route.request().postDataJSON(), { version: 'v2' })
      return route.fulfill({ json: { slug: 'oda' } })
    }
  })
  await page.goto(WIKI)
  await expect(page.getByText('They weren’t told of yours.')).toBeVisible()
  await page.getByRole('link', { name: 'Hidden from players' }).click()
  await expect(page.locator('.wiki-rows a')).toHaveText([/The Tollkeeper/])
  await page.goto(`${WIKI}/oda`)
  await expect(page.getByRole('heading', { name: 'GM notes' })).toBeVisible()
  await expect(page.locator('.wiki-page a')).toHaveText(['him', 'Nobody yet', 'the Halt'])
  await page.getByRole('button', { name: 'Hide from players' }).click()
  await expect(page.getByRole('button', { name: 'Show to players' })).toBeVisible()
  await page.getByRole('link', { name: 'Nobody yet' }).click()
  await expect(page.getByLabel('Title')).toHaveValue('Nobody yet')
})

test('what is written of a hidden page stays its own when a player’s takes the address', async ({
  page
}) => {
  const spy = {
    ...oda,
    hidden: true,
    body: 'A spy.',
    gmNotes: '',
    notesVersion: 'n1',
    mayRun: true
  }
  let now = spy
  const saved: object[] = []
  await standIn(page, {
    ...base,
    [`GET ${AT}`]: wikiList([oda], true),
    [`GET ${AT}/oda`]: (route: Route) => route.fulfill({ json: now }),
    [`GET ${AT}/oda-2`]: { ...spy, slug: 'oda-2', body: 'Two spies.' },
    [`PUT ${AT}/oda`]: (route: Route) => {
      saved.push(route.request().postDataJSON())
      return route.fulfill({ json: { slug: 'oda-2' } })
    }
  })
  await page.goto(`${WIKI}/oda`)
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Page', { exact: true }).fill('Two spies.')
  now = { ...spy, id: 'p2', version: 'v9', hidden: false, body: 'Kind.' }
  await page.reload()
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByLabel('Page', { exact: true })).toHaveValue('Kind.')
  now = spy
  await page.reload()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByLabel('Page', { exact: true })).toHaveValue('Two spies.')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(`${WIKI}/oda-2`)
  expect(saved).toMatchObject([{ id: 'p1', version: 'v1', body: 'Two spies.' }])
})

test('a page added from what only the GM reads starts hidden', async ({ page }) => {
  const added: object[] = []
  await standIn(page, {
    ...base,
    [`GET ${AT}`]: wikiList([oda], true),
    [`GET ${AT}/oda`]: { ...oda, gmNotes: '', notesVersion: 'n1', mayRun: true },
    [`POST ${AT}`]: (route: Route) => {
      added.push(route.request().postDataJSON())
      return route.fulfill({ status: 201, json: { slug: 'new' } })
    }
  })
  await page.goto(`${WIKI}/oda`)
  await page.getByRole('button', { name: 'Edit' }).click()
  for (const [label, name] of [
    ['GM notes', 'The traitor'],
    ['Page', 'Joss']
  ] as const) {
    await page.getByLabel(label, { exact: true }).fill('')
    await page.getByLabel(label, { exact: true }).focus()
    await page.keyboard.type(`[[${name}`)
    await page.keyboard.press('Enter')
    // Twice adds it once.
    await page.getByRole('listbox').getByRole('option', { name: 'Lore' }).dblclick()
    await expect(page.getByLabel(label, { exact: true })).toHaveValue(`[[${name}]]`)
  }
  expect(added).toHaveLength(2)
  expect(added[0]).toMatchObject({ title: 'The traitor', hidden: true })
  expect(added[1]).not.toHaveProperty('hidden')
})

test('a kind left before it was named is still asked for', async ({ page }) => {
  await standIn(page, { ...base, [`GET ${AT}`]: wikiList([oda], true) })
  await page.goto(`${WIKI}?new=`)
  await page.getByLabel('Kind', { exact: true }).selectOption('Another kind…')
  await expect(page.getByLabel('What this kind is called')).toHaveValue('')
  await page.reload()
  await expect(page.getByLabel('What this kind is called')).toBeVisible()
})

test('a page asked for by its name leaves another half-written one alone', async ({ page }) => {
  await standIn(page, { ...base, [`GET ${AT}`]: wikiList([oda]) })
  await page.goto(WIKI)
  await page
    .getByRole('link', { name: 'New page' })
    .or(page.getByRole('button', { name: 'New page' }))
    .click()
  await page.getByLabel('Title').fill('Cinder Halt')
  await page.goto(`${WIKI}?new=Joss`)
  await page.getByLabel('Page', { exact: true }).fill('A driver.')
  await page.goto(`${WIKI}?new=`)
  await expect(page.getByLabel('Title')).toHaveValue('Cinder Halt')
})

test('a save is read in its history, and put back', async ({ page }) => {
  let back = 0
  await standIn(page, {
    ...base,
    [`GET ${AT}`]: wikiList([oda]),
    [`GET ${AT}/oda`]: oda,
    [`GET ${AT}/oda/history`]: {
      edits: [2, 1].map(id => ({
        id,
        by: oda.changedBy,
        at: 1_760_000_000 + id,
        gmOnly: false,
        notesChanged: false,
        current: id === 2
      }))
    },
    [`GET ${AT}/oda/history/1`]: { ...oda, body: 'As she was.' },
    [`POST ${AT}/oda/history/1`]: (route: Route) => {
      back++
      return route.fulfill({ json: { slug: 'oda' } })
    }
  })
  await page.goto(`${WIKI}/oda`)
  await page.getByRole('link', { name: 'History' }).click()
  const saves = page.locator('.wiki-saves > li')
  await expect(saves).toHaveCount(2)
  await expect(saves.first().getByRole('button', { name: 'Put this back' })).toHaveCount(0)
  await saves.last().getByRole('button', { name: 'Read' }).click()
  await expect(saves.last()).toContainText('As she was.')
  await saves.last().getByRole('button', { name: 'Put this back' }).click()
  await expect.poll(() => back).toBe(1)
})

for (const [what, from] of [
  ['a page', '/campaigns/lantern-road/oda'],
  ['a table’s page', '/table/campaign/lantern-road/oda']
] as const)
  test(`the address ${what} had before leads to it`, async ({ page }) => {
    await standIn(page, { ...base, [`GET ${AT}`]: wikiList([oda]), [`GET ${AT}/oda`]: oda })
    await page.goto(from)
    await expect(page).toHaveURL(`${WIKI}/oda`)
    await expect(page.locator('.wiki-page')).toContainText('Oda Marrow')
  })

test('somebody not in the campaign has no Wiki tab', async ({ page }) => {
  await standIn(page, {
    ...base,
    'GET /homes/lantern-road': {
      asOf: 0,
      home: {
        ...CAMPAIGN_HOME,
        listing: { ...CAMPAIGN_HOME.listing, mine: null },
        member: false,
        roster: [CAMPAIGN_HOME.roster[0]]
      }
    }
  })
  await page.goto(WIKI)
  await expect(page).toHaveURL('/campaigns/lantern-road')
  await expect(
    page.getByRole('navigation', { name: 'Campaign', exact: true }).getByText('Wiki')
  ).toHaveCount(0)
})

for (const mode of ['light', 'dark'] as const)
  test(`the wiki reads well, in the ${mode}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: mode })
    await standIn(page, {
      ...base,
      [`GET ${AT}`]: wikiList([halt, oda, toll], true),
      [`GET ${AT}/oda`]: { ...oda, gmNotes: 'She lies.', notesVersion: 'n1', mayRun: true }
    })
    for (const path of [WIKI, `${WIKI}/oda`]) {
      await page.goto(path)
      await expect(page.locator('.wiki-rows, .wiki-page').first()).toBeVisible()
      expect(await axeScan(page)).toEqual([])
      expect(
        await page.evaluate('document.documentElement.scrollWidth - innerWidth')
      ).toBeLessThanOrEqual(0)
    }
    await page.getByRole('button', { name: 'Edit' }).click()
    await page.getByLabel('Page', { exact: true }).fill('[[h')
    await expect(page.getByRole('listbox')).toBeVisible()
    expect(await axeScan(page)).toEqual([])
  })
