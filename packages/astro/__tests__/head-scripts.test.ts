import { describe, expect, test } from 'bun:test'
import {
  breadcrumbList,
  headScripts,
  jsonLdScript,
  speculationRules,
  speculationRulesScript
} from '../src/head-tags'

describe('jsonLdScript', () => {
  test('writes a data block that no value can close', () => {
    const script = jsonLdScript({ name: 'a</script><b>\u2028' })
    expect(script.startsWith('<script type="application/ld+json">')).toBe(true)
    expect(script.match(/<\/script>/g)).toHaveLength(1)
    const body = script.slice(script.indexOf('>') + 1, -'</script>'.length)
    expect(JSON.parse(body)).toEqual({ name: 'a</script><b>\u2028' })
  })
})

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

  test('only prefetches without prerender, at the eagerness asked', () => {
    expect(speculationRules({ prerender: false, eagerness: 'conservative' })).toEqual({
      prefetch: [
        { source: 'document', where: { and: [{ href_matches: '/*' }] }, eagerness: 'conservative' }
      ]
    })
  })

  test('is written as a speculationrules script', () => {
    expect(speculationRulesScript()).toStartWith('<script type="speculationrules">{"prerender"')
  })
})

describe('headScripts', () => {
  test('writes JSON-LD, then breadcrumbs, then speculation rules; nothing when asked for none', () => {
    expect(headScripts({ site: 'https://lantern.example' })).toBe('')
    const html = headScripts({
      site: 'https://lantern.example',
      jsonLd: [{ '@type': 'Article' }, { '@type': 'Dataset' }],
      breadcrumbs: [{ name: 'Home', path: '/' }],
      speculation: true
    })
    const types = [...html.matchAll(/<script type="([^"]+)">/g)].map(m => m[1])
    expect(types).toEqual([
      'application/ld+json',
      'application/ld+json',
      'application/ld+json',
      'speculationrules'
    ])
    expect(html).toContain('"BreadcrumbList"')
  })
})
