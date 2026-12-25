// A campaign's wiki, as its site shows it. Lanternfall is an invented game.
import { html } from 'lit'
import type { WikiAsk, WikiEdit, WikiList, WikiPage, WikiView } from '@kithtown/core/kith'
import { NO_WORDS } from '../../src/internal/wiki-door'
import { keepDraft } from '../../src/internal/drafts'
import type { StWiki, WikiDoor } from '../../src/kith/wiki'
import type { Specimen, Specimens } from './specimen'

const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 12"><rect width="10" height="12" fill="#2f5d46"/><circle cx="5" cy="5" r="2.5" fill="#e9b949"/></svg>'
)}`

const ODA: WikiPage = {
  id: 'p1',
  slug: 'oda-marrow',
  title: 'Oda Marrow',
  oldTitles: [],
  kind: 'npc',
  summary: 'Keeps the ferry at Salt Gate, and everyone’s secrets.',
  body: 'She was the last to see the *Drowned Lantern* lit, and won’t say **who** put it out. Ask at [[Salt Gate]] or read [[The first keeper]].\n\n## What she wants\n\n- A new rope\n- Nobody asking about [[Hob|her brother]]',
  gmNotes: null,
  pictureUrl: PICTURE,
  hidden: false,
  player: null,
  version: 'v1',
  notesVersion: null,
  changedBy: { name: 'Mira' },
  changedAt: 1_766_000_000,
  sheetUrl: null,
  played: false,
  mayWrite: true,
  mayRun: false,
  mentions: [
    { in: 'page', slug: 'salt-gate', title: 'Salt Gate', kind: 'place', hidden: false },
    {
      in: 'recap',
      sessionId: 's1',
      title: 'Session 11',
      quote: 'Oda Marrow rowed us out past the wreck.',
      url: 'https://example.test/recap'
    }
  ]
}
const page = (
  slug: string,
  title: string,
  kind: string,
  some: Partial<WikiPage> = {}
): WikiPage => ({
  ...ODA,
  id: slug,
  slug,
  title,
  kind,
  summary: '',
  body: '',
  pictureUrl: null,
  mentions: [],
  ...some
})
const PAGES: readonly WikiPage[] = [
  page('wren', 'Wren', 'character', {
    player: { name: 'Dev' },
    played: true,
    sheetUrl: 'https://example.test/sheet'
  }),
  page('ada-grey', 'Ada Grey', 'character', {
    player: { name: 'Ada Grey' },
    noCharacter: true,
    played: true
  }),
  page('brindle', 'Brindle', 'character', {
    player: { name: 'Cy' },
    characterAway: 'example.test',
    played: true
  }),
  ODA,
  page('salt-gate', 'Salt Gate', 'place', { summary: 'Where the ferry lands.' }),
  page('first-keeper', 'The first keeper', 'lore'),
  page('tidewrights', 'The Tidewrights', 'Factions', { summary: 'They own the harbour.' })
]
const HOB = page('hob', 'Hob', 'npc', { hidden: true, summary: 'Not as drowned as they think.' })
const EDITS: readonly WikiEdit[] = [
  { id: 2, by: { name: 'Mira' }, at: 1_766_000_000, gmOnly: false, current: true },
  { id: 1, by: null, at: 1_765_000_000, gmOnly: true, current: false }
]

/** A Kith.town of six pages, and one more for its GM. */
function door(
  runs: boolean,
  pages: readonly WikiPage[] = runs ? [...PAGES, HOB] : PAGES
): WikiDoor {
  const list: WikiList = {
    pages,
    mayRun: runs,
    namesakes: runs ? [{ title: 'Hob', hidden: 'hob', shown: 'oda-marrow' }] : []
  }
  const answer = (ask: WikiAsk): unknown => {
    if (ask.act === 'list') return ask.q ? { ...list, pages: [] } : list
    if (ask.act === 'history') return { edits: EDITS }
    if (!('page' in ask)) return { slug: 'oda-marrow' }
    const found = pages.find(one => one.slug === ask.page)
    if (!found) throw new Error('That page isn’t in the wiki any more.')
    return runs && found.slug === 'oda-marrow'
      ? { ...found, mayRun: true, gmNotes: 'It was her. See [[Hob]].', notesVersion: 'n1' }
      : { ...found, mayRun: runs }
  }
  return { ask: async (ask: WikiAsk) => answer(ask), picture: async () => PICTURE } as WikiDoor
}

const PLAYERS = door(false)
const GMS = door(true)
const EMPTY = door(false, [])
const NONE: WikiDoor = { ask: async () => null as never, picture: async () => '' }
const AWAY: WikiDoor = {
  ask: () =>
    Promise.reject(new Error('Kith.town can’t be reached just now. Try again in a moment.')),
  picture: async () => ''
}

const wiki = (
  state: string,
  door: WikiDoor | undefined,
  view: WikiView = {},
  act?: (element: HTMLElement) => void
): Specimen => ({
  state,
  markup: html`<st-wiki drafts="specimen" .door=${door} .view=${view}></st-wiki>`,
  ...(act ? { act } : {})
})
const edit = (element: HTMLElement): void => {
  ;(element as StWiki).editing = true
}

keepDraft('wiki:specimen/+Bess', 'Bess', {
  words: { ...NO_WORDS, title: 'Bess', kind: '', summary: 'Lights the lamps.', hidden: true },
  base: null,
  filled: 'your NPC'
})
keepDraft('wiki:specimen/first-keeper', 'The first keeper', {
  words: {
    ...NO_WORDS,
    title: 'The first keeper',
    kind: 'lore',
    body: 'Mine.',
    pictureUrl: PICTURE
  },
  base: { id: 'first-keeper', version: 'v0', body: '' }
})

export const WIKI: Specimens = {
  'st-wiki': [
    wiki('before it is read', undefined),
    wiki('a campaign not on Kith.town', NONE),
    wiki('Kith.town away', AWAY),
    wiki('with no pages', EMPTY),
    wiki('a player’s', PLAYERS),
    wiki('its GM’s', GMS),
    wiki('a search that finds nothing', PLAYERS, { q: 'whale' }),
    wiki('a page, to a player', PLAYERS, { page: 'oda-marrow' }),
    wiki('a page, to its GM, with its history', GMS, { page: 'oda-marrow', history: true }),
    wiki('a character’s page', PLAYERS, { page: 'wren' }),
    wiki('a page that is gone', PLAYERS, { page: 'whale' }),
    wiki('a page being changed', PLAYERS, { page: 'oda-marrow' }, edit),
    wiki('a page being changed by its GM', GMS, { page: 'oda-marrow' }, edit),
    wiki('a page somebody else saved meanwhile', PLAYERS, { page: 'first-keeper' }, edit),
    wiki('a new page', PLAYERS, { new: 'Salt gate' }),
    wiki('a new page filled in from an NPC', GMS, { new: 'Bess' })
  ]
}
