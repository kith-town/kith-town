import { howToLinks, howToProblems } from '@kithtown/core/how-to'
import { describe, expect, it } from 'vitest'
import { HOW_TO } from '../src/how-to.ts'

const router = Object.values(
  import.meta.glob('../web/src/router.tsx', { query: '?raw', import: 'default', eager: true })
)[0] as string

describe('How to use', () => {
  it('has a page for every topic, and links only to topics it has', () => {
    expect(howToProblems(HOW_TO)).toEqual([])
  })

  it('links only to pages the site still has', () => {
    const pages = new Set([...router.matchAll(/path: '([^'$]+)'/g)].map(match => match[1]))
    // One topic linking to another is `howToProblems`' to check.
    const gone = howToLinks(HOW_TO).filter(
      href =>
        href.startsWith('/') &&
        !href.startsWith(`${HOW_TO.href}/`) &&
        !pages.has(href.split('#')[0])
    )
    expect(gone).toEqual([])
  })

  it('never links to the campaigns list, which opens as the front page signed out', () => {
    expect(howToLinks(HOW_TO)).not.toContain('/campaigns')
  })
})
