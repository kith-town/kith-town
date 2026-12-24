// Kith.town's theme as values, read from the kit's stylesheet
// (@kithtown/ui/themes/lantern.css), so what this site draws in it cannot drift.
import { packageFile } from '@kithtown/astro/og'

const css = new TextDecoder().decode(
  packageFile('@kithtown/ui/themes/lantern.css', import.meta.url)
)

/** Lantern's dark roles: the declarations of the stylesheet's first rule. */
export const LANTERN_DARK: string = /\[data-st-mode='dark'\] \{\n([^}]*?)\n\}/.exec(css)?.[1] ?? ''
if (!LANTERN_DARK.includes('--st-ground:'))
  throw new Error('themes/lantern.css no longer starts with its dark roles')

/** One dark role's value: `lanternDark('--st-brand')`. */
export function lanternDark(role: string): string {
  const value = new RegExp(`${role}: ([^;]+);`).exec(LANTERN_DARK)?.[1]
  if (value === undefined) throw new Error(`themes/lantern.css sets no ${role}`)
  return value
}
