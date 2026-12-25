/**
 * The specimen page's script: hands the spec `window.specimens`, which draws one
 * state of one element at a time. The elements themselves load beside it, every
 * one in `elements.json` (`serve.ts`).
 */
import { html, render } from 'lit'
import type { TemplateResult } from 'lit'
import { CONTROLS } from './specimens/controls'
import { LAYOUT } from './specimens/layout'
import { RECORDS } from './specimens/records'
import type { Specimen, Specimens } from './specimens/specimen'
import { WIKI } from './specimens/wiki'

const ALL: Specimens = { ...CONTROLS, ...LAYOUT, ...RECORDS, ...WIKI }

/** What the page offers the spec. */
export interface SpecimenPage {
  readonly tags: () => string[]
  readonly states: (tag: string) => string[]
  /** Draws one state and waits until it has settled; returns what is wrong with the specimen itself, or ''. */
  readonly show: (tag: string, state: string) => Promise<string>
}

declare global {
  interface Window {
    specimens: SpecimenPage
  }
}

function place({ place: where = 'main', markup }: Specimen): TemplateResult {
  if (where === 'page') return markup
  // An `<h2>` above it, as a site has: the kit's cards and panels are `<h3>`s.
  const main = where === 'main' ? markup : html`<p>The page.</p>`
  return html`<main><h1>Lanternfall</h1><h2>The table</h2>${main}</main>${where === 'after' ? markup : ''}`
}

/** Every kit element drawn under `root`, through shadow roots. */
function kitElements(root: ParentNode): Element[] {
  return [...root.querySelectorAll('*')].flatMap(element => [
    ...(element.localName.startsWith('st-') ? [element] : []),
    ...(element.shadowRoot ? kitElements(element.shadowRoot) : [])
  ])
}

/** Lit has rendered, twice over (an element may set a child's state), and nothing is still moving. */
async function settle(): Promise<void> {
  for (let pass = 0; pass < 3; pass++) {
    await Promise.all(
      kitElements(document).map(element => (element as { updateComplete?: unknown }).updateComplete)
    )
    await new Promise(done => requestAnimationFrame(done))
  }
  // A spinner turns for ever: only what ends is waited for.
  const ending = document
    .getAnimations()
    .filter(animation => animation.effect?.getComputedTiming().endTime !== Infinity)
  await Promise.allSettled(ending.map(animation => animation.finished))
}

/** Whether anything of the element takes room on the page: axe passes over what is not drawn. */
function drawn(element: Element): boolean {
  const { width, height } = element.getBoundingClientRect()
  return (
    (width > 0 && height > 0) ||
    [...element.children, ...(element.shadowRoot?.children ?? [])].some(drawn)
  )
}

let stage: HTMLElement | undefined

window.specimens = {
  tags: () => Object.keys(ALL),
  states: tag => (ALL[tag as keyof Specimens] ?? []).map(specimen => specimen.state),
  show: async (tag, state) => {
    const specimen = ALL[tag as keyof Specimens]?.find(each => each.state === state)
    if (specimen === undefined) return `no "${state}" specimen`
    if (customElements.get(tag) === undefined) return 'the element is not defined'
    // A fresh stage each time, so no state carries over; a notice's toaster goes with it.
    stage?.remove()
    stage = document.createElement('div')
    document.body.append(stage)
    render(place(specimen), stage)
    await settle()
    const element = stage.querySelector<HTMLElement>(tag)
    if (element === null) return 'the specimen does not hold the element'
    if (specimen.act !== undefined) {
      specimen.act(element)
      await settle()
    }
    return drawn(element) ? '' : 'the element drew nothing'
  }
}
