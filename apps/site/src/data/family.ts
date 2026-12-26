// What dev.kith.town draws around the framework's parts: where each one runs, and the sites
// that wear the kit. Themes are in styles/themes.css, keyed by `theme`.

export type Layer = 'page' | 'server' | 'under'

export interface Placement {
  readonly layer: Layer
  /** A few words on what it does, for the map. */
  readonly does: string
}

export const layers: readonly { readonly id: Layer; readonly name: string }[] = [
  { id: 'page', name: 'Page' },
  { id: 'server', name: 'Server' },
  { id: 'under', name: 'Core' }
]

/**
 * Where each part sits. One missing here lands in Core with its own description.
 * `kithtown` is all of them, so it heads the map instead.
 */
export const placements: Readonly<Record<string, Placement>> = {
  ui: { layer: 'page', does: 'Themeable web components' },
  astro: { layer: 'page', does: 'Pages, previews, API files' },
  worker: { layer: 'server', does: 'Sign-in, D1, backups' },
  api: { layer: 'server', does: 'Public dataset API' },
  bot: { layer: 'server', does: 'Discord commands' },
  client: { layer: 'server', does: "Kith.town's API, typed" },
  core: { layer: 'under', does: 'Citations, slugs, licences' },
  rules: { layer: 'under', does: 'Rules text by page' },
  gates: { layer: 'under', does: 'Site checks' }
}

export interface FamilySite {
  readonly name: string
  readonly href: string
  readonly theme: string
  /** What kind of site it is, in a few words. */
  readonly kind: string
  /** One sentence on what a visitor does there. */
  readonly pitch: string
  /** The Kith Framework's parts it runs on, by slug. */
  readonly parts: readonly string[]
  /** Left off the page for now; drop the flag to show it again. */
  readonly hidden?: true
}

/**
 * The sites built on the Kith Framework, each shown in its own theme. On a wide screen
 * the first two lead a row of their own and the rest share rows of three
 * (site.css).
 */
const sites: readonly FamilySite[] = [
  {
    name: 'SalvageUnion.io',
    href: 'https://salvageunion.io/',
    theme: 'salvage',
    kind: 'Rules site and app',
    pitch:
      'The Salvage Union SRD as linked, cited pages, a JSON API, a character builder and game manager, and a Discord bot.',
    parts: ['ui', 'astro', 'worker', 'api', 'bot', 'core', 'rules', 'gates']
  },
  {
    name: 'Duality.town',
    href: 'https://duality.town/',
    theme: 'duality',
    kind: 'Rules site',
    pitch:
      'A searchable, linkable reference for the Daggerheart SRD, every entry cited to its page.',
    parts: ['ui', 'astro', 'worker', 'api', 'bot', 'core', 'rules', 'gates']
  },
  {
    name: 'Kith.town',
    href: 'https://kith.town/',
    theme: 'kith',
    kind: 'Campaign hub',
    pitch:
      'Campaigns and game days for a group, kept in one place and shown in Discord.',
    parts: ['ui']
  },
  {
    name: 'Vellum',
    href: 'https://vellumhud.com/',
    theme: 'vellum',
    kind: 'Character HUD',
    pitch:
      "A heads-up display for a character at the table, built from the Kith Framework's UI alone.",
    parts: ['ui'],
    // Links to Vellum are hidden for now (Jrvs, 16 Dec 2026).
    hidden: true
  },
  {
    name: 'RANDSUM',
    href: 'https://randsum.dev/',
    theme: 'randsum',
    kind: 'Dice',
    pitch:
      'Dice notation and rollers. It stands on its own; the Kith Framework, the rules sites and dev.kith.town roll with it.',
    parts: ['ui']
  }
]

/** The sites the page shows: all but the hidden ones. */
export const family: readonly FamilySite[] = sites.filter(site => !site.hidden)
