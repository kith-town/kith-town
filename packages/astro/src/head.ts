/**
 * A page's head: its title, description, canonical address and link
 * preview, as the tags every SRD site writes, and its structured data and
 * speculation rules (`headScripts`). `@kithtown/astro/Head.astro`
 * renders them; a React or other renderer can map {@link headTags} itself.
 */

export interface PageHead {
  /** The page's title, as the tab shows it. */
  title: string
  /** One or two sentences: search results and link previews show it. */
  description?: string | undefined
  /** The site's origin: `https://lantern.example`. A path on it is ignored. */
  site: string
  /** The page's whole path, Astro's `base` included: `Astro.url.pathname`. */
  path: string
  /**
   * The link preview image: an absolute URL, or a path that, like `path`,
   * includes Astro's `base` (`/srd/og/x.png`); a relative one is read from the page.
   */
  image?: string | undefined
  /** The preview image's alt text. */
  imageAlt?: string | undefined
  /** The site's name, for `og:site_name`. */
  siteName?: string | undefined
  /** `og:type`. Default `website`. */
  type?: 'website' | 'article' | undefined
  /** Keep the page out of search results (a search's results, the offline page). */
  noindex?: boolean | undefined
}

/** One head tag: its element, its attributes, and a title's text. */
export interface HeadTag {
  tag: 'title' | 'meta' | 'link'
  attrs: Readonly<Record<string, string>>
  text?: string
}

/** `path` on the site's origin: any path `site` carries is dropped, as `path` is the page's whole path. */
const absolute = (site: string, path: string): string =>
  // A request path such as `//other.example/x` stays on this origin.
  new URL(path.replace(/^\/{2,}/, '/'), new URL(site).origin).href

/** The head tags for a page, in the order they are written. */
export function headTags(head: PageHead): HeadTag[] {
  const url = absolute(head.site, head.path)
  const tags: HeadTag[] = [
    { tag: 'title', attrs: {}, text: head.title },
    { tag: 'link', attrs: { rel: 'canonical', href: url } }
  ]
  if (head.description)
    tags.push({ tag: 'meta', attrs: { name: 'description', content: head.description } })
  if (head.noindex) tags.push({ tag: 'meta', attrs: { name: 'robots', content: 'noindex' } })
  tags.push(
    { tag: 'meta', attrs: { property: 'og:type', content: head.type ?? 'website' } },
    { tag: 'meta', attrs: { property: 'og:url', content: url } },
    { tag: 'meta', attrs: { property: 'og:title', content: head.title } }
  )
  if (head.siteName)
    tags.push({ tag: 'meta', attrs: { property: 'og:site_name', content: head.siteName } })
  if (head.description)
    tags.push({ tag: 'meta', attrs: { property: 'og:description', content: head.description } })
  if (head.image) {
    tags.push({
      tag: 'meta',
      // A relative image path is relative to the page, as a browser reads it.
      attrs: {
        property: 'og:image',
        content: new URL(head.image, absolute(head.site, head.path)).href
      }
    })
    if (head.imageAlt)
      tags.push({ tag: 'meta', attrs: { property: 'og:image:alt', content: head.imageAlt } })
  }
  tags.push({
    tag: 'meta',
    attrs: { name: 'twitter:card', content: head.image ? 'summary_large_image' : 'summary' }
  })
  return tags
}

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

/** The tags as HTML, every value escaped. */
export function renderHead(tags: readonly HeadTag[]): string {
  return tags
    .map(({ tag, attrs, text }) => {
      const attributes = Object.entries(attrs)
        .map(([name, value]) => ` ${name}="${escapeHtml(value)}"`)
        .join('')
      return tag === 'title'
        ? `<title${attributes}>${escapeHtml(text ?? '')}</title>`
        : `<${tag}${attributes}>`
    })
    .join('\n')
}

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

/** Structured data (schema.org JSON-LD) as its `<script type="application/ld+json">`. */
export function jsonLdScript(data: Readonly<Record<string, unknown>>): string {
  return `<script type="application/ld+json">${scriptSafe(JSON.stringify(data))}</script>`
}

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

/** What a page's head adds besides its tags: structured data and speculation rules. */
export interface HeadScripts {
  /** The site's origin, for the breadcrumbs' absolute URLs. */
  readonly site: string
  /** The page's own structured data (an `Article`, a `Dataset`…), one block each. */
  readonly jsonLd?:
    | Readonly<Record<string, unknown>>
    | readonly Readonly<Record<string, unknown>>[]
    | undefined
  /** The page's trail, home first, written as a `BreadcrumbList`. Empty or absent: none. */
  readonly breadcrumbs?: readonly Crumb[] | undefined
  /** Speculation rules: `true` for the defaults, options, or absent for none. */
  readonly speculation?: boolean | SpeculationOptions | undefined
}

/** The head's `<script>` blocks, in order: the page's JSON-LD, its breadcrumbs, the speculation rules. */
export function headScripts(head: HeadScripts): string {
  const data =
    head.jsonLd === undefined ? [] : Array.isArray(head.jsonLd) ? head.jsonLd : [head.jsonLd]
  const scripts = data.map(jsonLdScript)
  if (head.breadcrumbs?.length)
    scripts.push(jsonLdScript(breadcrumbList(head.site, head.breadcrumbs)))
  if (head.speculation)
    scripts.push(speculationRulesScript(head.speculation === true ? {} : head.speculation))
  return scripts.join('\n')
}
