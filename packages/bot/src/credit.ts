// The family's footer, the bots' counterpart to the sites' footer stamps:
// every JRVS.works bot ends its cards on it, in its own design, so the bots
// read as one family. Markdown, for a Text Display or a `footer`.

/** Rolls by RANDSUM, linking to randsum.dev. */
const ROLLS_BY_RANDSUM = 'Rolls by [RANDSUM](https://randsum.dev)'

/** The site's domain from its URL (`https://salvageunion.io/` → `salvageunion.io`), or a bare domain as given. */
function siteDomain(site: string): string {
  return /^https?:\/\//.test(site) ? new URL(site).host : site.replace(/\/+$/, '')
}

/**
 * A card's footer, without Discord's `-# ` subtext prefix: the site that
 * summoned the bot, then the dice credit, both linked.
 * `botFooter('https://salvageunion.io')` reads "salvageunion.io || Rolls by RANDSUM".
 */
export function botFooter(site: string): string {
  const domain = siteDomain(site)
  // `||` is escaped: bare, Discord would read it as a spoiler mark.
  return `[${domain}](https://${domain}) \\|\\| ${ROLLS_BY_RANDSUM}`
}

/**
 * The rules source as its own field, above the footer: "**Source** Core Book p.12".
 * The citation is the site's own (book and page, every printing).
 */
export function sourceField(citation: string): string {
  return `**Source** ${citation}`
}
