// Server rendering: turns markup that uses the elements into HTML with each
// element's shadow root already filled in (Declarative Shadow DOM), so pages
// show the kit from the first frame, before any script runs. In the browser,
// import the elements as usual; each replaces its server-rendered copy with
// the live one on upgrade.
//
//   import { renderToString } from '@kithtown/ui/ssr'
//   const html = await renderToString('<st-state kind="not-found"></st-state>')
//
// Runs where Lit resolves its `node` build: Node, Bun and Deno, so an Astro
// site's build (prerendered pages) and Node servers. Cloudflare Workers load
// Lit's browser build, which needs a DOM: prerender those pages, or let the
// elements render in the browser. Needs @lit-labs/ssr installed.
import { render } from '@lit-labs/ssr'
import { collectResult } from '@lit-labs/ssr/lib/render-result.js'
import { html as staticHtml, unsafeStatic } from 'lit/static-html.js'
import { kebab } from './internal/attributes'
import './box'
import './stack'
import './cluster'
import './page'
import './button'
import './field'
import './select'
import './checkbox'
import './radio'
import './radio-group'
import './switch'
import './tabs'
import './tab-list'
import './tab'
import './tab-panel'
import './segmented'
import './tooltip'
import './dialog'
import './confirm'
import './stop-sign'
import './stop-notice'
import './popover'
import './toaster'
import './rolling'
import './state'
import './entity-card'
import './stat-block'
import './citation'
import './search'
import './prose'
import './note'
import './status'
import './inbox-item'
import './sheet'
import './stat-row'
import './sheet-columns'
import './share'
import './live'
import './data-table'
import './month'
import './account-menu'
import './install-prompt'
import './footer'
import './jrvs-works-stamp'
import './kithtown-stamp'
import './tip-jar'
import './theme-toggle'
import './discord-reply'
import './backup-tools'

/**
 * An element this entry does not define would render as an empty tag and say
 * nothing, so it is refused: Kith.town's own are defined by `@kithtown/ui/kith/ssr`.
 */
function assertDefined(tag: string): void {
  if (customElements.get(tag) === undefined)
    throw new Error(
      `<${tag}> is not defined here, so it cannot be server-rendered. Kith.town's own elements render through @kithtown/ui/kith/ssr (kithtown/kith/ui/ssr).`
    )
}

/**
 * Renders HTML that contains `<st-*>` tags. Attributes carry the properties
 * (arrays as JSON). Lit keeps a compiled template for every distinct string it
 * is given, for the life of the process, so pass markup that is fixed at build
 * time; for content that varies per request, use `renderElement`.
 */
export async function renderToString(markup: string): Promise<string> {
  for (const [, tag = ''] of markup.matchAll(/<(st-[a-z0-9-]+)/g)) assertDefined(tag)
  return collectResult(render(staticHtml`${unsafeStatic(markup)}`))
}

/** An attribute value: a string or number as is, `true` as a bare attribute, an object or array as JSON. `false`, `undefined` and `null` leave it out. */
export type AttributeValue = string | number | boolean | object | undefined | null

const escapeAttribute = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

/**
 * One `<st-*>` tag as markup, its properties written as attributes
 * (`signInHref` → `sign-in-href`). `inner` is HTML to put inside it, such as
 * its slotted content.
 */
export function elementMarkup(
  tag: string,
  properties: Readonly<Record<string, AttributeValue>>,
  inner = ''
): string {
  const attributes = Object.entries(properties).flatMap(([name, value]) => {
    if (value === undefined || value === null || value === false) return []
    if (value === true) return [kebab(name)]
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
    return [`${kebab(name)}="${escapeAttribute(text)}"`]
  })
  return `<${tag}${attributes.map(attribute => ` ${attribute}`).join('')}>${inner}</${tag}>`
}

/** One template per tag and set of attribute names, so the cache stays as small as the kit. */
const templates = new Map<string, TemplateStringsArray>()

function templateFor(tag: string, names: readonly string[]): TemplateStringsArray {
  const key = `${tag} ${names.join(' ')}`
  const cached = templates.get(key)
  if (cached !== undefined) return cached
  const strings = [`<${tag}`]
  for (const name of names) {
    strings[strings.length - 1] += ` ${name}="`
    strings.push('"')
  }
  strings[strings.length - 1] += `></${tag}>`
  const template = Object.assign([...strings], {
    raw: [...strings]
  }) as unknown as TemplateStringsArray
  templates.set(key, template)
  return template
}

/**
 * One `<st-*>` element rendered with its shadow root filled in, its properties
 * written as attributes as `elementMarkup` writes them. `inner` is HTML for
 * its slots, put in as it is: content that is already server-rendered (an
 * Astro wrapper inside another) is not rendered a second time.
 */
export async function renderElement(
  tag: string,
  properties: Readonly<Record<string, AttributeValue>>,
  inner = ''
): Promise<string> {
  if (!/^st-[a-z0-9-]+$/.test(tag))
    throw new Error(`renderElement renders st-* elements, not <${tag}>`)
  assertDefined(tag)
  const names: string[] = []
  const values: unknown[] = []
  for (const [name, value] of Object.entries(properties)) {
    if (value === undefined || value === null || value === false) continue
    names.push(kebab(name))
    values.push(
      value === true ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
    )
  }
  const html = await collectResult(
    render({ ['_$litType$']: 1, strings: templateFor(tag, names), values })
  )
  // The slot content goes in after rendering, untouched: Lit would render any
  // st-* element in it again, giving it a second shadow root.
  const close = html.lastIndexOf(`</${tag}>`)
  return `${html.slice(0, close)}${inner}${html.slice(close)}`
}
