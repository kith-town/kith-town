import { afterEach, expect, mock, spyOn, test } from 'bun:test'
import type { WikiAsk, WikiList, WikiPage, WikiView } from '@kithtown/core/kith'
import { draftNames } from '../src/internal/drafts'
import { WikiRefusal } from '../src/internal/wiki-door'
import type { StWikiEditor } from '../src/internal/wiki-editor'
import type { StWikiHistory } from '../src/internal/wiki-history'
import type { StWikiText } from '../src/internal/wiki-text'
import { startWikiPage, wikiDoor } from '../src/kith/wiki'
import type { StWiki, WikiDoor, WikiGo } from '../src/kith/wiki'
import { signOutHere } from '../src/sign-out'

const realFetch = globalThis.fetch
afterEach(() => {
  mock.restore()
  document.body.replaceChildren()
  sessionStorage.clear()
  localStorage.clear()
  globalThis.fetch = realFetch
})

const ODA: WikiPage = {
  id: 'p1',
  slug: 'oda',
  title: 'Oda Marrow',
  oldTitles: [],
  kind: 'npc',
  summary: 'Keeps the ferry.',
  body: 'She knows **[[Salt Gate|the gate]]** and [[Nobody]].',
  gmNotes: null,
  pictureUrl: null,
  hidden: false,
  player: null,
  version: 'v1',
  notesVersion: null,
  changedBy: { name: 'Wren' },
  changedAt: 1_766_000_000,
  sheetUrl: null,
  played: false,
  mayWrite: true,
  mayRun: false,
  mentions: []
}
const GATE: WikiPage = {
  ...ODA,
  id: 'p2',
  slug: 'salt-gate',
  title: 'Salt Gate',
  kind: 'place',
  summary: '',
  body: ''
}

interface Made {
  element: StWiki
  asked: WikiAsk[]
  went: WikiGo[]
  pages: WikiPage[]
}
type Refuse = (ask: WikiAsk) => Error | undefined

const settled = async (element: StWiki): Promise<void> => {
  for (let turn = 0; turn < 8; turn += 1) {
    await Promise.resolve()
    await element.updateComplete
  }
}

async function mount(
  view: WikiView = {},
  { mayRun = false, refuse = () => undefined }: { mayRun?: boolean; refuse?: Refuse } = {}
): Promise<Made> {
  const asked: WikiAsk[] = []
  const pages = [ODA, GATE].map(page => ({ ...page, mayRun }))
  const answer = (ask: WikiAsk): unknown => {
    if (ask.act === 'list') return { pages, mayRun, namesakes: [] } satisfies WikiList
    if (ask.act === 'add') return { slug: 'new-page' }
    const page = pages.find(one => one.slug === ask.page)
    if (!page) throw new WikiRefusal('There’s no page there.', 404)
    if (ask.act === 'page') return page
    if (ask.act === 'save') Object.assign(page, ask.words, { version: 'v2' })
    if (ask.act === 'hide') page.hidden = ask.hidden
    if (ask.act === 'history')
      return { edits: [{ id: 7, by: null, at: 1_766_000_000, gmOnly: false, current: false }] }
    if (ask.act === 'edit') return { ...page, body: 'As it was.' }
    return { slug: page.slug }
  }
  const door = {
    ask: async (ask: WikiAsk) => {
      asked.push(ask)
      const no = refuse(ask)
      if (no) throw no
      return answer(ask)
    },
    picture: async () => 'https://example.test/a.png'
  } as WikiDoor
  const element = document.createElement('st-wiki') as StWiki
  const went: WikiGo[] = []
  element.addEventListener('st-wiki-go', event => went.push((event as CustomEvent<WikiGo>).detail))
  element.drafts = 'ada/1'
  element.view = view
  element.door = door
  document.body.append(element)
  await settled(element)
  return { element, asked, went, pages }
}

const words = (root: Element): string =>
  [...root.shadowRoot!.children]
    .map(one => one.textContent)
    .join(' ')
    .replace(/\s+/g, ' ')
const pick = (root: Element, tag: string, text: string): HTMLElement => {
  const found = [...root.shadowRoot!.querySelectorAll<HTMLElement>(tag)].find(
    one => (one.getAttribute('label') ?? one.textContent)?.replace(/\s+/g, ' ').trim() === text
  )
  if (!found) throw new Error(`no ${text} in: ${words(root)}`)
  return found
}
const editorOf = (element: StWiki): StWikiEditor => {
  const editor = element.shadowRoot!.querySelector('st-wiki-editor') as StWikiEditor | null
  if (!editor) throw new Error(`no editor in: ${words(element)}`)
  return editor
}
const type = (root: Element, selector: string, value: string): void => {
  const field = root.shadowRoot!.querySelector<HTMLInputElement>(selector)!
  field.value = value
  field.dispatchEvent(new Event('input'))
}
const submit = async (element: StWiki): Promise<void> => {
  editorOf(element).shadowRoot!.querySelector('form')!.dispatchEvent(new Event('submit'))
  await settled(element)
}

test('the list is by kind, and a press opens a page and says where', async () => {
  const { element, went } = await mount()
  expect(words(element)).toContain('All pages 2')
  expect(words(element)).toContain('NPCs 1')
  element.shadowRoot!.querySelector<HTMLElement>('.rows a')!.click()
  await settled(element)
  expect(went).toEqual([{ view: { page: 'oda' }, href: '?page=oda', replace: false }])
  expect(words(element)).toContain('Wren changed this on')
  expect(element.shadowRoot!.activeElement?.id).toBe('title')
})

test('a press with a key held is the browser’s', async () => {
  const { element, went } = await mount()
  element
    .shadowRoot!.querySelector('.rows a')!
    .dispatchEvent(new MouseEvent('click', { ctrlKey: true, cancelable: true }))
  expect(went).toEqual([])
})

test('a link leads to its page; to one nobody wrote, only its GM', async () => {
  const player = await mount({ page: 'oda' })
  const links = (made: Made): string[] =>
    [...made.element.shadowRoot!.querySelectorAll('.prose a')].map(
      a => `${a.textContent} ${a.getAttribute('href')}`
    )
  expect(links(player)).toEqual(['the gate ?page=salt-gate'])
  expect(words(player.element)).toContain('She knows the gate and Nobody.')
  expect(links(await mount({ page: 'oda' }, { mayRun: true }))).toEqual([
    'the gate ?page=salt-gate',
    'Nobody ?new=Nobody'
  ])
})

test('a campaign not on Kith.town says so; one that can’t be read offers to try again', async () => {
  const { element } = await mount({}, { refuse: () => new WikiRefusal('Away.', 503) })
  expect(words(element)).toContain('Away.')
  element.door = { ask: async () => null as never, picture: async () => '' }
  await settled(element)
  expect(words(element)).toContain('this campaign isn’t there yet')
})

test('a page’s address with Kith.town away says so too', async () => {
  const { element } = await mount({ page: 'oda' }, { refuse: () => new WikiRefusal('Away.', 503) })
  expect(words(element)).toContain('Away.')
  expect(pick(element, 'st-button', 'Try again')).toBeDefined()
})

test('a save that lands after its editor was left moves nobody', async () => {
  const { element, went } = await mount({ page: 'oda' })
  pick(element, 'st-button', 'Edit').click()
  await settled(element)
  type(editorOf(element), '#title', 'Oda')
  editorOf(element).shadowRoot!.querySelector('form')!.dispatchEvent(new Event('submit'))
  element.view = { page: 'salt-gate' }
  await settled(element)
  expect(went).toEqual([])
  expect(draftNames()).toEqual([])
})

test('signing out in another tab puts an open editor away, and nothing of it is kept', async () => {
  const { element } = await mount({ page: 'oda' })
  pick(element, 'st-button', 'Edit').click()
  await settled(element)
  const editor = editorOf(element)
  type(editor, '#title', 'Oda')
  window.dispatchEvent(
    Object.assign(new Event('storage'), { key: 'st-drafts-cleared', newValue: '1' })
  )
  type(editor, '#title', 'Odas')
  await settled(element)
  expect(element.editing).toBe(false)
  expect(draftNames()).toEqual([])
})

test('a page hidden meanwhile stays hidden', async () => {
  // happy-dom throws when a dialog beside what has the focus asks where that is.
  spyOn(HTMLElement.prototype, 'focus').mockImplementation(() => {})
  let once = true
  const { element, asked, pages } = await mount(
    { page: 'oda' },
    {
      mayRun: true,
      refuse: ask => {
        if (ask.act !== 'save' || !once) return undefined
        once = false
        pages[0] = { ...pages[0]!, version: 'v9', hidden: true, kind: 'lore' }
        return new WikiRefusal('Somebody saved it.', 409)
      }
    }
  )
  pick(element, 'st-button', 'Edit').click()
  await settled(element)
  type(editorOf(element), 'input[name="summary"]', 'Mine.')
  await submit(element)
  expect(words(editorOf(element))).toContain('Its kind is Lore.')
  await submit(element)
  expect(asked.findLast(ask => ask.act === 'save')).toMatchObject({ words: { hidden: true } })
})

test('a change sends what it began from, and a player never the GM’s part', async () => {
  const { element, asked } = await mount({ page: 'oda' })
  pick(element, 'st-button', 'Edit').click()
  await settled(element)
  type(editorOf(element), 'input[name="summary"]', 'Drowned.')
  expect(draftNames()).toEqual(['Oda Marrow'])
  await submit(element)
  expect(asked.find(ask => ask.act === 'save')).toEqual({
    act: 'save',
    page: 'oda',
    words: {
      title: 'Oda Marrow',
      kind: 'npc',
      summary: 'Drowned.',
      body: ODA.body,
      pictureUrl: null
    },
    from: { id: 'p1', version: 'v1' },
    given: ODA.body
  })
  expect(draftNames()).toEqual([])
  expect(words(element)).toContain('Drowned.')
})

test('somebody else’s save is shown before these words can go over it', async () => {
  let once = true
  const { element, asked, pages } = await mount(
    { page: 'oda' },
    {
      refuse: ask => {
        if (ask.act !== 'save' || !once) return undefined
        once = false
        pages[0] = { ...pages[0]!, version: 'v9', body: 'Theirs.', changedBy: { name: 'Dev' } }
        return new WikiRefusal('Somebody saved it.', 409)
      }
    }
  )
  pick(element, 'st-button', 'Edit').click()
  await settled(element)
  type(editorOf(element), 'input[name="summary"]', 'Mine.')
  await submit(element)
  const said = words(editorOf(element))
  expect(said).toContain('Dev saved this page while you were writing.')
  expect(said).toContain('Theirs.')
  expect(said).toContain('Save mine instead')
  await submit(element)
  expect(asked.findLast(ask => ask.act === 'save')).toMatchObject({
    from: { version: 'v9' },
    given: ODA.body
  })
})

test('a save whose answer was lost isn’t a conflict', async () => {
  const { element, pages } = await mount(
    { page: 'oda' },
    {
      refuse: ask => {
        if (ask.act !== 'save') return undefined
        pages[0] = { ...pages[0]!, version: 'v2', summary: 'Mine.' }
        return new WikiRefusal('Away.', 0)
      }
    }
  )
  pick(element, 'st-button', 'Edit').click()
  await settled(element)
  type(editorOf(element), 'input[name="summary"]', 'Mine.')
  await submit(element)
  expect(element.editing).toBe(false)
  expect(words(element)).toContain('Mine.')
})

test('a page can’t be saved with no title', async () => {
  const { element, asked } = await mount({ new: '' })
  await submit(element)
  expect(words(editorOf(element))).toContain('Give it a title.')
  expect(asked.some(ask => ask.act === 'add')).toBe(false)
})

test('a page begun from the site’s own NPC is hidden until its GM says otherwise', async () => {
  const view = startWikiPage('ada/1', {
    title: 'Hob ',
    kind: 'npc',
    about: 'A lamplighter.',
    gmNotes: 'Lit the fire.',
    from: 'your NPC'
  })
  expect(view).toEqual({ new: 'Hob' })
  const { element, asked, went } = await mount(view, { mayRun: true })
  expect(words(editorOf(element))).toContain('Filled in from your NPC.')
  await submit(element)
  expect(asked.find(ask => ask.act === 'add')).toEqual({
    act: 'add',
    words: {
      title: 'Hob',
      kind: 'npc',
      summary: 'A lamplighter.',
      body: '',
      pictureUrl: null,
      gmNotes: 'Lit the fire.',
      hidden: true
    }
  })
  expect(went.at(-1)).toEqual({ view: { page: 'new-page' }, href: '?page=new-page', replace: true })
  expect(draftNames()).toEqual([])
})

test('filled in by somebody who can’t hide it, it says who will read it', async () => {
  const view = startWikiPage('ada/1', {
    title: 'Hob',
    kind: 'npc',
    about: 'A lamplighter.',
    gmNotes: 'Lit the fire.',
    from: 'your NPC'
  })
  const { element } = await mount(view)
  expect(words(editorOf(element))).toContain('everyone in it can read this once you save')
})

test('begun again, it has the NPC’s words as they are now, unless somebody wrote in it', async () => {
  const begin = (about: string) =>
    startWikiPage('ada/1', { title: 'Hob', kind: 'npc', about, from: 'your NPC' })
  const { element } = await mount({}, { mayRun: true })
  const open = async (view: WikiView): Promise<HTMLInputElement> => {
    element.view = {}
    await settled(element)
    element.view = view
    await settled(element)
    return pick(editorOf(element), 'input[name="summary"]', '') as HTMLInputElement
  }
  begin('A lamplighter.')
  expect((await open(begin('A thief.'))).value).toBe('A thief.')
  type(editorOf(element), 'input[name="summary"]', 'A thief, once.')
  expect((await open(begin('A baker.'))).value).toBe('A thief, once.')
})

test('a title the wiki has already is said, with the way to it', async () => {
  const { element } = await mount({ new: 'oda marrow' })
  expect(words(editorOf(element))).toContain('has a page with that title already: Oda Marrow')
})

test('[[ offers the pages, and Enter takes one', async () => {
  const { element } = await mount({ new: 'Lamp' })
  const text = editorOf(element).shadowRoot!.querySelector('st-wiki-text') as StWikiText
  const box = text.shadowRoot!.querySelector('textarea')!
  box.value = 'At the [[sal'
  box.setSelectionRange(12, 12)
  box.dispatchEvent(new Event('input'))
  await text.updateComplete
  expect(words(text)).toContain('Salt Gate')
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  await text.updateComplete
  expect(editorOf(element).words.body).toBe('At the [[Salt Gate]]')
})

test('the buttons over the words write the symbols', async () => {
  const { element } = await mount({ new: 'Lamp' })
  const text = editorOf(element).shadowRoot!.querySelector('st-wiki-text') as StWikiText
  const box = text.shadowRoot!.querySelector('textarea')!
  box.value = 'Salt Gate'
  box.dispatchEvent(new Event('input'))
  await text.updateComplete
  const press = async (name: string) => {
    const all = [...text.shadowRoot!.querySelectorAll<HTMLElement>('[role="group"] st-button')]
    all.find(one => one.textContent === name)!.click()
    await settled(element)
  }
  box.setSelectionRange(0, 9)
  await press('Bold')
  expect(editorOf(element).words.body).toBe('**Salt Gate**')
  await press('Bold')
  await press('Link a page')
  expect(editorOf(element).words.body).toBe('[[Salt Gate]]')
  expect(words(text)).toContain('1 to choose from')
})

test('an old save can be read and put back', async () => {
  const { element, asked } = await mount({ page: 'oda', history: true })
  const saves = element.shadowRoot!.querySelector('st-wiki-history') as StWikiHistory
  const [read, back] = saves.shadowRoot!.querySelectorAll<HTMLElement>('st-button')
  read!.click()
  await settled(element)
  expect(words(saves)).toContain('As it was.')
  back!.click()
  await settled(element)
  expect(asked.find(ask => ask.act === 'back')).toEqual({
    act: 'back',
    page: 'oda',
    edit: 7,
    from: { id: 'p1', version: 'v1' }
  })
})

test('signing out warns of a page not saved, then takes it away', async () => {
  startWikiPage('ada/1', { title: 'Hob', kind: 'npc', from: 'your NPC' })
  const warned: (readonly string[])[] = []
  const answer = await signOutHere({
    kept: [],
    end: async () => {},
    ask: async unsaved => {
      warned.push(unsaved)
      return true
    }
  })
  expect(answer).toBe('signed-out')
  expect(warned).toEqual([['Hob']])
  expect(draftNames()).toEqual([])
})

test('the door says what the site said, or that Kith.town is away', async () => {
  const door = wikiDoor('/wiki')
  const answers = [
    Response.json({ wiki: null }),
    Response.json({ errorMessage: 'Not yours.' }, { status: 403 }),
    new Response('<html>', { status: 502 })
  ]
  globalThis.fetch = (async () => answers.shift()!) as unknown as typeof fetch
  expect(await door.ask({ act: 'list' })).toBeNull()
  expect(door.ask({ act: 'list' })).rejects.toThrow('Not yours.')
  expect(door.ask({ act: 'list' })).rejects.toThrow('Kith.town can’t be reached just now')
})
