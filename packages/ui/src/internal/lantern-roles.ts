// Lantern: Kith.town's colours and type ("Lantern, hotter" in brand/README.md),
// as the kit's --st-* roles, dark and light. The one source: `themes/lantern.css`
// is written from it (`bun scripts/lantern-css.ts`, held by a test), the Kith
// section a game site shows wears it, and an app that draws in
// Lantern outside CSS (a link preview image) reads the values here.

/** One mode of Lantern: every --st-* colour role, plus the few Lantern adds. */
export interface LanternRoles {
  readonly ground: string
  readonly raised: string
  readonly sunken: string
  readonly overlay: string
  readonly line: string
  readonly lineStrong: string
  readonly ink: string
  readonly inkMuted: string
  readonly inkSubtle: string
  /** Ember: the one hot colour, for the GM, the lit table and the primary action. */
  readonly brand: string
  readonly onBrand: string
  /** Brass: who runs a game, and small highlights. */
  readonly accent: string
  /** The red fill of a button that can't be taken back, its words and its edge. */
  readonly danger: string
  readonly onDanger: string
  readonly dangerEdge: string
  /** Red words and outlines on `ground` or `raised`. */
  readonly dangerInk: string
  readonly success: string
  readonly warning: string
  readonly focus: string
  readonly shadow: string
  /** A surface raised above `raised` (a card's inner panel). Lantern's own, not a kit role. */
  readonly panel: string
  /** A hairline between rows, quieter than `line`. Lantern's own. */
  readonly rule: string
  /** Link text on `ground`. Lantern's own. */
  readonly link: string
}

/** Lantern's type: Schibsted Grotesk headings over Hanken Grotesk, small text in Bricolage Grotesque. */
export interface LanternFonts {
  readonly body: string
  readonly display: string
  readonly label: string
  readonly mono: string
}

/** Lantern, dark (the default) and light. */
export interface Lantern {
  readonly dark: LanternRoles
  readonly light: LanternRoles
  readonly fonts: LanternFonts
}

export const LANTERN: Lantern = {
  dark: {
    ground: '#160f0b',
    raised: '#261b15',
    sunken: '#100a07',
    overlay: 'rgb(12 10 9 / 0.7)',
    line: '#4a382c',
    lineStrong: '#8f7b6b',
    ink: '#fff6ec',
    inkMuted: '#cdbcad',
    inkSubtle: '#cdbcad',
    brand: '#ff6a2b',
    onBrand: '#160f0b',
    accent: '#f3c35c',
    danger: '#9c1f1f',
    onDanger: '#fbfaf7',
    dangerEdge: '#f08a7a',
    dangerInk: '#ff9d94',
    success: '#5fbf7a',
    warning: '#f2c94c',
    focus: '#ff6a2b',
    shadow: '0 8px 28px rgb(0 0 0 / 0.45)',
    panel: '#31241c',
    rule: '#3a2b21',
    link: '#ff9a66'
  },
  light: {
    ground: '#fbf4ea',
    raised: '#fffdf9',
    sunken: '#fbf4ea',
    overlay: 'rgb(34 22 15 / 0.45)',
    line: '#ddc8b1',
    lineStrong: '#8b7462',
    ink: '#22160f',
    inkMuted: '#6b5547',
    inkSubtle: '#6b5547',
    // Deeper than the art's #d9541a, so white on it clears 4.5:1.
    brand: '#b83e0e',
    onBrand: '#ffffff',
    accent: '#8a5f0c',
    danger: '#9c1f1f',
    onDanger: '#fbfaf7',
    dangerEdge: '#9c1f1f',
    dangerInk: '#9c1f1f',
    success: '#24733c',
    warning: '#7a5c06',
    focus: '#b83e0e',
    shadow: '0 8px 28px rgb(34 22 15 / 0.18)',
    panel: '#e9d9c4',
    rule: '#e6d4bf',
    link: '#b3440f'
  },
  fonts: {
    body: '"Hanken Grotesk", system-ui, sans-serif',
    display: '"Schibsted Grotesk", "Hanken Grotesk", system-ui, sans-serif',
    label: '"Bricolage Grotesque", "Hanken Grotesk", system-ui, sans-serif',
    mono: '"Spline Sans Mono", ui-monospace, monospace'
  }
}

/** The kit's role for each colour key: `inkMuted` is `--st-ink-muted`. Lantern's own keys have none. */
const KIT_ROLES: readonly (keyof LanternRoles)[] = [
  'ground',
  'raised',
  'sunken',
  'overlay',
  'line',
  'lineStrong',
  'ink',
  'inkMuted',
  'inkSubtle',
  'brand',
  'onBrand',
  'accent',
  'danger',
  'onDanger',
  'dangerEdge',
  'dangerInk',
  'success',
  'warning',
  'focus',
  'shadow'
]

const kebab = (key: string): string => key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)

/** One mode's declarations, `--st-ground: #160f0b;` and so on, one per line. */
export function lanternDeclarations(mode: 'dark' | 'light', indent = '  '): string {
  const roles = LANTERN[mode]
  const fonts = LANTERN.fonts
  return [
    `color-scheme: ${mode};`,
    ...KIT_ROLES.map(key => `--st-${kebab(key)}: ${roles[key]};`),
    `--st-font-body: ${fonts.body};`,
    `--st-font-display: ${fonts.display};`,
    `--st-font-mono: ${fonts.mono};`
  ]
    .map(line => `${indent}${line.replaceAll('"', "'")}`)
    .join('\n')
}

/**
 * `themes/lantern.css`: dark by default, light when the system asks, on :root;
 * `data-st-mode="dark"` or `"light"` on any element forces one there.
 */
export function lanternCss(): string {
  return `/*
 * Lantern: Kith.town's theme for @kithtown/ui (brand/README.md, "Lantern, hotter"):
 * coal ground, ember for actions, brass for who runs a game. Written from
 * packages/ui/src/internal/lantern-roles.ts by \`bun scripts/lantern-css.ts\`; never edit it by hand.
 *
 *   import '@kithtown/ui/themes/lantern.css'
 *
 * Dark by default and light when the system asks, on :root. Force one with
 * data-st-mode="dark" or "light" on <html> (or any element, for a section).
 * It sets only --st-* roles; the site loads the fonts.
 */
:root,
[data-st-mode='dark'] {
${lanternDeclarations('dark')}
}

@media (prefers-color-scheme: light) {
  :root:not([data-st-mode='dark']) {
${lanternDeclarations('light', '    ')}
  }
}

[data-st-mode='light'] {
${lanternDeclarations('light')}
}
`
}
