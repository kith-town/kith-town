import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { axeViolations } from 'jrvs-works-ci/playwright/axe'

/**
 * WCAG 2.2 AA (the family's axe scan) over every element in `elements.json`, in
 * each of its states (`specimens/`), in the kit's themes by day and by night. An
 * element with no specimen fails, so a new one can't be missed.
 */
const ELEMENTS = JSON.parse(
  readFileSync(join(import.meta.dirname, '../elements.json'), 'utf8')
) as readonly { readonly tag: string }[]

/** What a page can wear: the kit's fallbacks with no theme, and each theme by day and by night. */
const LOOKS = [
  { theme: '', mode: 'light' },
  ...['sage', 'lantern'].flatMap(theme => [
    { theme, mode: 'light' },
    { theme, mode: 'dark' }
  ])
]

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => 'specimens' in window)
})

test('every specimen is of an element the kit has', async ({ page }) => {
  const tags = await page.evaluate(() => window.specimens.tags())
  expect(tags.toSorted()).toEqual(ELEMENTS.map(({ tag }) => tag).toSorted())
})

for (const { tag } of ELEMENTS) {
  test(`${tag} has no accessibility violations`, async ({ page }) => {
    const states = await page.evaluate(name => window.specimens.states(name), tag)
    expect(states, `write ${tag} a specimen in e2e/specimens/`).not.toEqual([])
    const found: string[] = []
    for (const { theme, mode } of LOOKS) {
      await page.evaluate(
        ([name, scheme]) => {
          document.documentElement.dataset.stMode = scheme
          for (const sheet of document.querySelectorAll<HTMLStyleElement>('style[data-theme]'))
            sheet.disabled = sheet.dataset.theme !== name
        },
        [theme, mode] as const
      )
      for (const state of states) {
        const where = `${state} (${theme || 'no theme'}, ${mode})`
        const wrong = await page.evaluate(([name, which]) => window.specimens.show(name, which), [
          tag,
          state
        ] as const)
        if (wrong !== '') found.push(`${where}: ${wrong}`)
        for (const { id, nodes } of await axeViolations(page))
          found.push(...nodes.map(node => `${where}: ${id}: ${node.html}\n${node.failureSummary}`))
      }
    }
    expect(found).toEqual([])
  })
}

for (const state of ['member, a long name', 'member, a session named with a link'])
  test(`${state}: wraps, never wider than its page`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    await page.evaluate(which => {
      // A grid with no track size, as a site lays out a campaign's home.
      document.body.style.display = 'grid'
      return window.specimens.show('st-campaign-card', which)
    }, state)
    const wide = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    expect(wide[0]).toBeLessThanOrEqual(wide[1] ?? 0)
  })

test('a roll list on a phone breaks a result between words, never inside one', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.evaluate(() => {
    // The column a site leaves it, inside a card.
    document.body.style.inlineSize = '15rem'
    return window.specimens.show('st-roll-list', 'results of long words')
  })
  const results = page.locator('st-roll-list .result')
  await expect(results).toHaveCount(4)
  const split = await results.evaluateAll(all =>
    all.flatMap(result => {
      const text = [...result.childNodes].find(node => node instanceof Text && node.data.trim())
      return [...(text?.textContent ?? '').matchAll(/\S+/g)].flatMap(({ 0: word, index }) => {
        const range = document.createRange()
        range.setStart(text as Node, index)
        range.setEnd(text as Node, index + word.length)
        return range.getClientRects().length > 1 ? [word] : []
      })
    })
  )
  // Only a word with no room of its own, which stays inside the list.
  expect(split).toEqual(['x'.repeat(80)])
  const list = page.locator('st-roll-list .all')
  expect(await list.evaluate(all => all.scrollWidth - all.clientWidth)).toBe(0)
})

test('a menu whose button scrolls away keeps the focus on its item', async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML =
      '<main style="height: 4000px"><st-menu label="More for Wren"><button id="edit">Edit</button></st-menu></main>'
  })
  await page.locator('st-menu').evaluate(menu => (menu as HTMLElement).focus())
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('#edit')).toBeFocused()
  await page.evaluate(() => {
    scrollTo(0, 2000)
  })
  await page.waitForTimeout(200)
  await expect(page.locator('#edit')).toBeFocused()
})

test('a native menu opens beside the site’s own button, over a card that clips', async ({
  page
}) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<div id="card" style="margin: 20px; overflow: hidden; height: 40px; width: 300px">
      <st-menu native label="Lantern" align="start" offset="8">
        <button slot="trigger" id="trigger" type="button">Lit</button>
        <div role="menuitem" id="first">Spent</div>
        <div role="menuitem">Refill</div>
      </st-menu></div>`
  })
  const trigger = page.locator('#trigger')
  const row = page.locator('#first')
  await trigger.click()
  await expect(row).toBeInViewport()
  const [button, panel] = await Promise.all([
    trigger.boundingBox(),
    page.locator('st-menu').evaluate(menu => {
      const popover = menu.shadowRoot?.querySelector('st-popover')
      const box = popover?.shadowRoot?.querySelector('.panel')?.getBoundingClientRect()
      return box === undefined ? null : { x: box.x, y: box.y }
    })
  ])
  if (button === null || panel === null) throw new Error('Nothing is drawn')
  expect(Math.abs(panel.x - button.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(panel.y - (button.y + button.height + 8))).toBeLessThanOrEqual(1)
  await trigger.click()
  await expect(row).toBeHidden()
  await page.keyboard.press('Enter')
  await expect(row).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(row).toBeHidden()
  await expect(trigger).toBeFocused()
})
