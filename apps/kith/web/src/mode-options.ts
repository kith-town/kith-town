/**
 * What the head script (vite.config.ts) and the header's toggle must agree on: where the
 * choice is kept, and the browser bar's colour, the site header's in each mode. The privacy
 * page (public/privacy.html) reads the same key.
 */
export const MODE = {
  storageKey: 'kith.theme',
  lightColor: '#f2e6d6',
  darkColor: '#261b15'
} as const
