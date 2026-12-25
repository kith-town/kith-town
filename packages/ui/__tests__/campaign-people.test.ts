import { afterEach, describe, expect, test } from 'bun:test'
import type { CampaignPersonShown, StCampaignPeople } from '../src/kith/people'
import '../src/kith/people'

async function mount(people?: readonly CampaignPersonShown[]): Promise<ShadowRoot> {
  document.body.innerHTML = '<st-campaign-people></st-campaign-people>'
  const element = document.querySelector('st-campaign-people') as StCampaignPeople
  element.people = people
  await element.updateComplete
  return element.shadowRoot as ShadowRoot
}
const labels = (root: ShadowRoot) => [...root.querySelectorAll('h2')].map(h => h.textContent)

afterEach(() => document.body.replaceChildren())

describe('<st-campaign-people>', () => {
  test('whoever runs it comes first, then the players', async () => {
    const root = await mount([
      { name: 'Tomas', detail: 'Oriel' },
      { name: 'Mira', runs: true }
    ])
    expect(labels(root)).toEqual(['Run by', 'Players'])
    expect([...root.querySelectorAll('.first')].map(first => first.textContent)).toEqual([
      'Mira',
      'Oriel'
    ])
  })

  test('a player is under their character, or under that they have none', async () => {
    const root = await mount([{ name: 'Tomas', detail: 'Oriel' }, { name: 'Ada' }])
    expect([...root.querySelectorAll('.first')].map(first => first.textContent)).toEqual([
      'Oriel',
      'No character yet'
    ])
    expect([...root.querySelectorAll('.under')].map(under => under.textContent)).toEqual([
      'Tomas',
      'Ada'
    ])
  })

  test('says nobody has joined, and nothing until it is known', async () => {
    expect((await mount([{ name: 'Mira', runs: true }])).textContent).toContain(
      'Nobody has joined yet.'
    )
    expect(labels(await mount())).toEqual([])
  })

  test('links a character only to a web address', async () => {
    const root = await mount([
      { name: 'Tomas', detail: 'Oriel', href: '/characters/oriel/' },
      { name: 'Ada', detail: 'Bram', href: 'javascript:alert(1)' }
    ])
    expect([...root.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual([
      '/characters/oriel/'
    ])
    expect(root.textContent).toContain('Bram')
  })
})
