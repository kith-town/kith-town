import { needlessScroll } from '@kithtown/gates/playwright'
import { expect, test } from '@playwright/test'

/**
 * `needlessScroll`'s reading of a page, on markup made for it: what counts as
 * drawn, and what is only a box. Its findings are unit-tested in the kit
 * (`packages/gates/__tests__/playwright.test.ts`).
 */
const FOOTER = '<footer style="height:60px;flex:none">Lanternfall</footer>'
const LINES = '<p style="height:1200px;margin:0">A long tale.</p><p style="margin:0">The end.</p>'

/** A page in the kit's shell: at least a screen tall, `main` taking the spare height. */
const shell = (main: string, footer: string = FOOTER): string =>
  `<!doctype html><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;flex-direction:column}main{flex:1 0 auto}</style><main>${main}</main>${footer}`

const HOLDS = {
  'a short page': shell('<p>One line.</p>'),
  'a long page': shell(LINES),
  "a last paragraph's margin inside a block": shell(`<div>${LINES}<p>And a coda.</p></div>`),
  'a sticky bar in the room it leaves': shell(
    `${LINES}<div style="height:200px;position:sticky;bottom:0"><p style="margin:0">Step 1</p><button style="margin-top:140px">Next</button></div>`
  ),
  'a custom element that draws itself, whatever it wraps': shell(
    `${LINES}<x-chart><p>Rolls.</p></x-chart>`
  ),
  'content between main and the footer': shell(
    LINES,
    `<aside style="height:400px;flex:none"><p style="margin:380px 0 0">More tales.</p></aside>${FOOTER}`
  ),
  'a picture tucked under the footer': shell(
    `<h1>The map</h1><img alt="" width="300" height="900" style="display:block;margin-bottom:-10px" src="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>">`
  ),
  'a painted box': shell(`${LINES}<div style="height:300px;background:teal">\n<!---->\n</div>`),
  'a black box': shell(`${LINES}<div style="height:300px;background:#000"></div>`),
  'a stuck block after sections laid out late': shell(
    `${'<section style="content-visibility:auto;contain-intrinsic-size:auto 100px"><p style="height:3000px;margin:0">A tale.</p></section>'.repeat(2)}<div style="height:500px;padding-top:460px;position:sticky;top:0"><p style="margin:0">Its end.</p></div>`
  ),
  'a painted box with words for a screen reader alone': shell(
    `${LINES}<div style="height:400px;background:teal"><span style="position:absolute;width:1px;height:1px;overflow:hidden">Map</span></div>`
  ),
  'a last section the browser lays out late': shell(
    '<p style="height:8000px;margin:0">A tale.</p><section style="content-visibility:auto;contain-intrinsic-size:auto 1000px"><p style="height:580px;margin:0">Its end.</p><p style="margin:0">Fin.</p></section>'
  ),
  'art drawn before an empty box': shell(
    `<style>.art::before{content:"";display:block;height:300px;background:teal}</style>${LINES}<div class="art"></div>`
  ),
  'art drawn after a heading': shell(
    `<style>.art::after{content:"";display:block;height:300px;background:teal}</style>${LINES}<div class="art"><h2>The map</h2></div>`
  ),
  'an edge on an empty box': shell(
    `${LINES}<div style="margin-top:200px;border-top:1px solid teal"></div>`
  ),
  'a hairline rule': shell(
    `${LINES}<hr style="margin:200px 0 0;border:0;border-top:1px solid teal">`
  ),
  'a body whose overflow is the window’s': shell(
    `<style>html,body{height:100%;overflow-x:hidden}html{overflow:visible}</style>${LINES}`
  ),
  'a placed box no static clip holds': shell(
    `<p style="height:700px">A tale.</p><div style="overflow:hidden;height:20px"><p style="position:absolute;top:1450px">Its end.</p></div><div style="height:730px"></div>`
  ),
  'a bar stuck to both edges': shell(
    `<p style="height:1500px;margin:0">A tale.</p><div style="position:sticky;top:0;bottom:0;height:50px"><button>Next</button></div>`
  ),
  'sections that fade in on scroll': shell(
    `${LINES}<p style="height:600px;margin:0">Wait.</p><p style="opacity:0;margin:0">Here.</p>`
  ),
  "a phone's boxless footer, hidden beside the one that shows": shell(
    '<p>One line.</p>',
    `${FOOTER}<div style="display:none"><footer style="display:contents"><p>Lanternfall</p></footer></div>`
  ),
  'a hidden footer': shell(LINES, '<footer style="display:none">Lanternfall</footer>')
}

const FAILS = {
  'a nested block that holds a screen': [
    shell('<div><div style="min-height:100vh"><p>Nothing found.</p></div></div>'),
    /of nothing above the footer/
  ],
  'a custom element that frames an empty page': [
    shell('<x-frame style="display:block;height:1500px"><p>Nothing yet.</p></x-frame>'),
    /of nothing above the footer/
  ],
  'a list in a short scroller, over empty room': [
    shell(`<div style="height:200px;overflow:auto">${LINES}</div><div style="height:900px"></div>`),
    /of nothing above the footer/
  ],
  'a page that fits but for the foot of its footer': [
    shell(
      '<p style="height:calc(100vh - 100px);margin:0">A page.</p><p style="margin:0">Its end.</p>',
      '<footer style="padding-bottom:90px">Lanternfall</footer>'
    ),
    /only over the \d+px of nothing at the foot/
  ],
  'a main as tall as the screen, over a footer': [
    shell(
      '<style>main{min-height:100vh}</style><p style="height:calc(100vh - 160px);margin:0"></p><p style="margin:0">One line.</p>'
    ),
    /of nothing above the footer/
  ],
  'an empty main in a shadow root': [
    `<!doctype html><meta name="viewport" content="width=device-width"><x-page><p>One line.</p>${FOOTER.replace('<footer', '<footer slot="foot"')}</x-page>`,
    /of nothing above the footer/
  ],
  'a folded panel at the foot of an empty page': [
    shell(
      '<p>One line.</p><div style="height:1500px"></div><div style="height:0;overflow:hidden"><p>Folded.</p></div>'
    ),
    /of nothing above the footer/
  ],
  'a clearfix on an empty box': [
    shell(
      '<style>.fix::after{content:"";display:table}</style><p>One line.</p><div class="fix" style="height:1500px"></div>'
    ),
    /of nothing above the footer/
  ],
  'words in a closed fold over empty room': [
    shell(
      `<details><summary>More</summary>${'Folded words. <br>'.repeat(80)}</details><div style="height:1500px"></div>`
    ),
    /of nothing above the footer/
  ],
  'a clear spacer': [
    shell(
      '<p>One line.</p><div style="height:1500px;background:oklch(0.5 0.1 20 / 0);border-bottom:1px solid transparent"></div>'
    ),
    /of nothing above the footer/
  ],
  'a control hidden at the foot of an empty page': [
    shell(
      '<p>One line.</p><div style="height:1500px"></div><input type="checkbox" style="opacity:0;width:1px;height:1px;margin:0">'
    ),
    /of nothing above the footer/
  ],
  'a boxless footer high on a short page': [
    shell(
      '<p>One line.</p>',
      '<footer style="display:contents"><p>Lanternfall</p></footer><div style="height:300px"></div>'
    ),
    /a short page's footer ends/
  ],
  'an empty page with no footer': [
    shell('<div style="min-height:150vh"><p>One line.</p></div>', ''),
    /of nothing above its end/
  ],
  'a contents list stuck to the top of an empty column': [
    shell(
      '<div style="display:grid;grid-template-columns:1fr 1fr;height:2500px"><p>One line.</p><div><nav style="position:sticky;top:0;height:300px">Contents</nav></div></div>'
    ),
    /of nothing above the footer/
  ],
  'a slotted list in a short scroller, over empty room': [
    shell(`<x-scroller>${LINES}</x-scroller><div style="height:900px"></div>`),
    /of nothing above the footer/
  ],
  'words for a screen reader alone at the foot of an empty page': [
    shell(
      '<div style="height:1500px;display:flex;flex-direction:column;justify-content:space-between"><p>One line.</p><p style="position:absolute;top:1490px;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Saved.</p></div>'
    ),
    /of nothing above the footer/
  ]
} as const

/** The custom elements above, by what each draws in its shadow root. */
const ELEMENTS = {
  'x-chart': '<slot></slot><div style="height:300px;background:teal"></div>',
  'x-frame': '<div style="height:100%"><slot></slot></div>',
  'x-page': '<main style="height:1500px"><slot></slot></main><slot name="foot"></slot>',
  'x-scroller': '<div style="height:200px;overflow:auto"><slot></slot></div>'
}

test.beforeEach(async ({ page }) => {
  // A string, since Kith's types are a Worker's: they have no `HTMLElement`.
  await page.addInitScript(`
    for (const [name, markup] of Object.entries(${JSON.stringify(ELEMENTS)}))
      customElements.define(name, class extends HTMLElement {
        constructor() {
          super()
          this.attachShadow({ mode: 'open' }).innerHTML =
            '<style>:host{display:block}</style>' + markup
        }
      })
  `)
  await page.goto('about:blank')
})

for (const [name, markup] of Object.entries(HOLDS)) {
  test(`${name} holds`, async ({ page }) => {
    await page.setContent(markup)
    expect(await needlessScroll(page)).toEqual([])
  })
}

for (const [name, [markup, finding]] of Object.entries(FAILS)) {
  test(`${name} is found`, async ({ page }) => {
    await page.setContent(markup)
    expect(await needlessScroll(page)).toEqual([expect.stringMatching(finding)])
  })
}

test('a page that fills the window by design is held to its footer', async ({ page }) => {
  await page.setContent(shell('<div style="height:1500px"></div>'))
  expect(await needlessScroll(page, { room: false })).toEqual([])
})
