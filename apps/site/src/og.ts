// dev.kith.town's link preview image, drawn at build by the kit's own renderer
// (@kithtown/astro/og) in the Lantern Dev look: the Kith.town mark, the
// wordmark and the tagline on the night ground.
import {
  dataUri,
  h,
  img,
  packageFile,
  type PreviewFont,
  type PreviewNode
} from '@kithtown/astro/og'
import { lanternDark } from './lantern.ts'

/** Where the image is served, and what the page heads name. */
export const OG_PATH = '/og/site.png'

/** What the image says under the name. */
export const TAGLINE =
  'Tools for tables: rules pages, dice, a Discord bot and the server behind them, in one open-source TypeScript framework.'

const role = (name: string): string => lanternDark(`--st-${name}`)
const C = {
  ground: role('ground'),
  raised: role('raised'),
  line: role('line'),
  ink: role('ink'),
  muted: role('ink-muted'),
  brand: role('brand'),
  onBrand: role('on-brand')
} as const

const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M16.00 32.00A16 16 0 1 1 48.00 32.00A16 16 0 1 1 16.00 32.00ZM19.50 32.00A12.5 12.5 0 1 0 44.50 32.00A12.5 12.5 0 1 0 19.50 32.00ZM26.50 8.50A5.5 5.5 0 1 1 37.50 8.50A5.5 5.5 0 1 1 26.50 8.50ZM47.35 20.25A5 5 0 1 1 57.35 20.25A5 5 0 1 1 47.35 20.25ZM47.35 43.75A5 5 0 1 1 57.35 43.75A5 5 0 1 1 47.35 43.75ZM27.00 55.50A5 5 0 1 1 37.00 55.50A5 5 0 1 1 27.00 55.50ZM6.65 43.75A5 5 0 1 1 16.65 43.75A5 5 0 1 1 6.65 43.75ZM6.65 20.25A5 5 0 1 1 16.65 20.25A5 5 0 1 1 6.65 20.25Z" fill="${C.brand}" fill-rule="evenodd"/></svg>`

const font = (file: string): Uint8Array => packageFile(`@fontsource/${file}`, import.meta.url)

export const fonts = (): PreviewFont[] => [
  {
    name: 'Schibsted Grotesk',
    data: font('schibsted-grotesk/files/schibsted-grotesk-latin-800-normal.woff'),
    weight: 800
  },
  {
    name: 'Hanken Grotesk',
    data: font('hanken-grotesk/files/hanken-grotesk-latin-400-normal.woff'),
    weight: 400
  },
  {
    name: 'IBM Plex Mono',
    data: font('ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff'),
    weight: 600
  }
]

/** The one preview: the site's name and what it is. */
export function draw(tagline: string): PreviewNode {
  return h(
    'div',
    {
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center',
      padding: '0 96px',
      background: C.ground,
      color: C.ink,
      fontFamily: 'Hanken Grotesk'
    },
    h(
      'div',
      { display: 'flex', alignItems: 'center', gap: 32 },
      img(dataUri('image/svg+xml', MARK), 150),
      h(
        'div',
        { fontFamily: 'Schibsted Grotesk', fontWeight: 800, fontSize: 96, letterSpacing: -2 },
        'Kith Framework'
      ),
      h(
        'div',
        {
          fontFamily: 'IBM Plex Mono',
          fontWeight: 600,
          fontSize: 34,
          padding: '6px 18px',
          borderRadius: 10,
          background: C.brand,
          color: C.onBrand
        },
        'dev'
      )
    ),
    h(
      'div',
      { marginTop: 40, fontSize: 40, lineHeight: 1.35, color: C.muted, maxWidth: 960 },
      tagline
    )
  )
}
