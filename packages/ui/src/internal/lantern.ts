// Kith.town's own colours and type (its Lantern theme, `./lantern-roles.ts`), as
// values for the private `--_*` roles. The Kith section a game site shows
// (`<st-campaign-card variant="member">`) wears these whatever the site's
// theme, so it reads as Kith's, and in the mode the page is in: `light-dark()`
// follows the `color-scheme` it inherits, which a site's light/dark switch
// sets. Not a public entry.
import type { CSSResult } from 'lit'
import { unsafeCSS } from 'lit'
import { LANTERN } from './lantern-roles'
import type { LanternRoles } from './lantern-roles'

/** Each private role and the Lantern colour it takes. */
const ROLES: Readonly<Record<string, keyof LanternRoles>> = {
  '--_page': 'ground',
  '--_raised': 'raised',
  '--_line': 'line',
  '--_rule': 'rule',
  '--_line-strong': 'lineStrong',
  '--_ink': 'ink',
  '--_ink-muted': 'inkMuted',
  '--_label': 'accent',
  '--_brand': 'brand',
  '--_on-brand': 'onBrand',
  '--_link': 'link',
  '--_in': 'success',
  '--_maybe': 'warning',
  '--_out': 'danger',
  '--_focus': 'focus'
}

const { light, dark, fonts } = LANTERN

const colours = (value: (role: keyof LanternRoles) => string): string =>
  Object.entries(ROLES)
    .map(([name, role]) => `  ${name}: ${value(role)};`)
    .join('\n')

/**
 * Lantern's roles on the elements `selector` picks: light or dark with the page,
 * and dark in a browser without `light-dark()` (Safari before 17.5), where the
 * colours would otherwise all be lost.
 */
export const lantern = (selector: string): CSSResult =>
  unsafeCSS(`
${selector} {
${colours(role => dark[role])}
  --_font-body: ${fonts.body};
  --_font-display: ${fonts.display};
  --_font-label: ${fonts.label};
}
@supports (color: light-dark(#000, #fff)) {
${selector} {
${colours(role => `light-dark(${light[role]}, ${dark[role]})`)}
}
}
`)
