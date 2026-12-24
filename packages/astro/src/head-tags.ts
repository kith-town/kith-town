/**
 * What a page's head adds besides its own tags: a Discord Component Embed,
 * its breadcrumb trail as structured data, and speculation rules. Every value
 * written into a `<script>` is escaped so none can close it.
 */

/** `path` on the site's origin: any path `site` carries is dropped, as `path` is the page's whole path. */
const absolute = (site: string, path: string): string =>
  // A request path such as `//other.example/x` stays on this origin.
  new URL(path.replace(/^\/{2,}/, '/'), new URL(site).origin).href

/**
 * A page's Discord Component Embed as its `<script id="discord:component-embed">`:
 * the card Discord draws when the page's link is pasted. `json` is
 * `componentEmbedJson(...)` from `kithtown/bot/components`, checked against
 * its budget there (`fitsComponentEmbed`). Each `<` is written as the JSON
 * escape `\u003c`, so a name can't end the element; anything that is not
 * JSON is refused.
 */
export function componentEmbedScript(json: string): string {
  JSON.parse(json)
  return `<script id="discord:component-embed" type="application/json">${json.replace(/</g, '\\u003c')}</script>`
}

/** JSON text made safe inside a `<script>`: each `<` (and the line separators) as a JSON escape, losslessly. */
const scriptSafe = (json: string): string =>
  json
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

/** One step of a page's breadcrumb trail: its name and its path (or absolute URL). */
export interface Crumb {
  readonly name: string
  readonly path: string
}

/** The trail as search reads it: a schema.org `BreadcrumbList`, every item an absolute URL on `site`. */
export function breadcrumbList(site: string, crumbs: readonly Crumb[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((crumb, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: crumb.name,
      item: /^https?:\/\//.test(crumb.path) ? crumb.path : absolute(site, crumb.path)
    }))
  }
}

/** How eagerly a browser speculates on a link: on press, on hover, or as soon as it sees it. */
export type Eagerness = 'conservative' | 'moderate' | 'eager'

/** What the speculation rules load ahead of a click. */
export interface SpeculationOptions {
  /**
   * Same-site paths never speculated, as URL patterns (`/app/*`, `/api/*`): pages that run
   * signed in, start work, or are a single-page app's shell. Sign-out and similar links belong
   * here too.
   */
  readonly exclude?: readonly string[]
  /** Default `moderate`: on hover, or a press on touch screens. */
  readonly eagerness?: Eagerness
  /**
   * Prerender the page (draw it whole) as well as prefetch it. Default `true`: a static,
   * cached page is cheap to draw. A page with work on load should hold it until shown
   * (`document.prerendering`).
   */
  readonly prerender?: boolean
}

/**
 * Speculation rules (browser-native, no script of the site's): a same-site link is prefetched,
 * and prerendered, as the reader reaches for it, so the click lands on a page already drawn.
 */
export function speculationRules(options: SpeculationOptions = {}): Record<string, unknown> {
  const where = {
    and: [
      { href_matches: '/*' },
      ...(options.exclude ?? []).map(href_matches => ({ not: { href_matches } }))
    ]
  }
  const rule = [{ source: 'document', where, eagerness: options.eagerness ?? 'moderate' }]
  return options.prerender === false ? { prefetch: rule } : { prerender: rule, prefetch: rule }
}

/**
 * The rules as their `<script type="speculationrules">`. A CSP that names scripts by hash must
 * name this one too (`csp` in the integration does), since such a policy ignores
 * `'inline-speculation-rules'`.
 */
export function speculationRulesScript(options: SpeculationOptions = {}): string {
  return `<script type="speculationrules">${scriptSafe(JSON.stringify(speculationRules(options)))}</script>`
}
