/**
 * What the head script (vite.config.ts) and the header's toggle must agree on: where the
 * choice is kept, and the browser bar's colour, Lantern's ground in each mode. The privacy
 * page (public/privacy.html) reads the same key.
 */
export const MODE = {
  storageKey: 'kith.theme',
  lightColor: '#fbf4ea',
  darkColor: '#160f0b'
} as const
