import { describe, expect, it } from 'vitest'

/**
 * Every page is in the split view the family shares (Jrvs, Dec 23). `SplitPage` draws the page's
 * one `<main>`, so a page outside it is one that draws its own.
 */
const sources = import.meta.glob('../web/src/**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>

/** Who may draw a `<main>`, and why. */
const OWN_MAIN: Record<string, string> = {
  'components/SplitPage.tsx': 'the split page itself',
  'components/Stage.tsx': 'signing in, and a page nobody is at',
  'components/Unreached.tsx': 'a wait for Kith.town to answer',
  'pages/Front.tsx': 'the front page',
  'pages/Landing.tsx': 'the slideshow',
  'pages/Poster.tsx': 'a campaign’s own page signed out, dark over its art',
  'pages/SignedIn.tsx': 'the way back from signing in',
  'router.tsx': 'a wait on the way to the sign-in page'
}

/** Routed pages with no `SplitPage`, and why. The pages under those of `FRAMES` are in theirs. */
const UNSPLIT: Record<string, string> = {
  Front: 'the front page',
  Landing: 'the slideshow',
  Join: 'on its way to the invite',
  SignedIn: 'the way back from signing in',
  Table: 'on its way to the campaign',
  Moved: 'on its way to the campaign',
  Tables: 'on its way to the list of campaigns',
  CircleSettingsTab: 'in the circle’s, from CirclePage',
  CircleChangesTab: 'in the circle’s, from CirclePage',
  CircleSignupsTab: 'in the circle’s, from CirclePage'
}

/** What draws the `SplitPage` around the pages the router gives no whole window, and your home. */
const FRAMES = ['pages/Campaign.tsx', 'pages/CirclePage.tsx', 'pages/Home.tsx']

const splits = (path: string) => /<SplitPage\b/.test(sources[`../web/src/${path}`] ?? '')

/** Each page the router gives the whole window, and whether its file draws a `SplitPage`. */
const router = sources['../web/src/router.tsx'] ?? ''
const whole = [
  ...router.matchAll(
    /getParentRoute: \(\) => (?:rootRoute|shell),\s*path: '([^']+)'[^}]*?component: (\w+)/g
  )
].map(([, path = '', component = '']) => {
  const file = router.match(
    new RegExp(`import \\{[^}]*\\b${component}\\b[^}]*\\} from '\\./(pages/[^']+)'`)
  )?.[1]
  return { path, component, split: splits(file ?? '') }
})

const drawing = Object.entries(sources)
  .filter(([, source]) => /<main\b/.test(source.replace(/\/\*[\s\S]*?\*\//g, '')))
  .map(([path]) => path.replace('../web/src/', ''))

describe('the split view', () => {
  it('holds every page: a new one is a SplitPage, not a <main> of its own', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50)
    expect(drawing.filter(path => !(path in OWN_MAIN))).toEqual([])
  })

  it('is on every page the router gives the whole window', () => {
    expect(whole.length).toBeGreaterThan(12)
    expect(whole.filter(page => !page.split && !(page.component in UNSPLIT))).toEqual([])
  })

  it('is around the campaigns, the circles and your home', () => {
    expect(FRAMES.filter(path => !splits(path))).toEqual([])
  })

  it('lists nobody who draws no <main> any more', () => {
    expect(Object.keys(OWN_MAIN).filter(path => !drawing.includes(path))).toEqual([])
  })
})
