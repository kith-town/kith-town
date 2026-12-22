import { describe, expect, it } from 'vitest'
import { siteOfCampaignLink, throughHandOff } from '../src/hand-off-sites.ts'

describe('throughHandOff', () => {
  it('sends a vassal site page through its hand-off, keeping the whole page', () => {
    expect(throughHandOff('https://salvageunion.io/campaigns/g/abc/?tab=play#x')).toBe(
      `https://salvageunion.io/auth/hand-off/?from=kith&to=${encodeURIComponent('/campaigns/g/abc/?tab=play#x')}`
    )
    expect(throughHandOff('https://duality.town/campaigns/c/1/')).toBe(
      'https://duality.town/auth/hand-off/?from=kith&to=%2Fcampaigns%2Fc%2F1%2F'
    )
  })

  it('leaves every other link as given', () => {
    for (const url of [
      'https://example.com/campaigns/1/',
      'https://www.salvageunion.io/x',
      'http://salvageunion.io/x',
      'https://salvageunion.io/auth/hand-off/?from=kith&to=%2F',
      'not a url'
    ])
      expect(throughHandOff(url)).toBe(url)
  })
})

describe('siteOfCampaignLink', () => {
  it('names the game site whose campaign a link goes to, and nothing else', () => {
    expect(siteOfCampaignLink('https://duality.town/campaigns/g/c-1/')).toBe('duality-town')
    expect(siteOfCampaignLink('https://duality.town/classes/bard/')).toBeUndefined()
    expect(siteOfCampaignLink('https://example.com/duality.town/')).toBeUndefined()
    expect(siteOfCampaignLink('not a url')).toBeUndefined()
  })
})
