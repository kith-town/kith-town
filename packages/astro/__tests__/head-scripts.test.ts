import { describe, expect, test } from 'bun:test'
import { breadcrumbList, speculationRules, speculationRulesScript } from '../src/head-tags'

describe('breadcrumbList', () => {
  test('numbers the trail and makes every item absolute on the site', () => {
    expect(
      breadcrumbList('https://lantern.example/srd', [
        { name: 'Home', path: '/' },
        { name: 'Spells', path: '/spells/' },
        { name: 'Elsewhere', path: 'https://other.example/x' }
      ])
    ).toEqual({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://lantern.example/' },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Spells',
          item: 'https://lantern.example/spells/'
        },
        { '@type': 'ListItem', position: 3, name: 'Elsewhere', item: 'https://other.example/x' }
      ]
    })
  })
})

describe('speculationRules', () => {
  test('prerenders and prefetches same-site links, moderately, minus the excluded', () => {
    const where = { and: [{ href_matches: '/*' }, { not: { href_matches: '/app/*' } }] }
    const rule = [{ source: 'document', where, eagerness: 'moderate' }]
    expect(speculationRules({ exclude: ['/app/*'] })).toEqual({ prerender: rule, prefetch: rule })
  })

  test('an app’s pages are fetched ahead and never drawn', () => {
    const rules = (not: string[]) => [
      {
        source: 'document',
        where: {
          and: [{ href_matches: '/*' }, ...not.map(href_matches => ({ not: { href_matches } }))]
        },
        eagerness: 'moderate'
      }
    ]
    expect(speculationRules({ exclude: ['/auth/*'], prefetchOnly: ['/build/*'] })).toEqual({
      prerender: rules(['/auth/*', '/build/*']),
      prefetch: rules(['/auth/*'])
    })
  })

  test('only prefetches without prerender', () => {
    expect(speculationRules({ prerender: false })).toEqual({
      prefetch: [
        { source: 'document', where: { and: [{ href_matches: '/*' }] }, eagerness: 'moderate' }
      ]
    })
  })

  test('is written as a speculationrules script', () => {
    expect(speculationRulesScript()).toStartWith('<script type="speculationrules">{"prerender"')
  })
})
