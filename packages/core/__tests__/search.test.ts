import { describe, expect, test } from 'bun:test'
import {
  matchSearchTokens,
  type SearchRanking,
  scoreSearchMatch,
  searchAliases,
  searchAliasTable,
  searchNameWords,
  searchOneSlipAway,
  searchSquashedName,
  searchWordForm,
  suggestSearchQuery,
  tokenizeSearchQuery
} from '@kithtown/core'
import { searchWordStem } from '../src/search'

// An invented game: a lantern-lit crawl with Glow, Oil and Foraging.
type Entry = { name: string; text: string; kind: string }
const ENTRIES: readonly Entry[] = [
  { name: 'Glow', text: 'How bright your lantern burns.', kind: 'stats' },
  { name: 'Lamp Oil', text: 'Fuel; at 0 your lantern gutters out.', kind: 'stats' },
  { name: 'Foraging', text: 'Search the cellars for oil and wicks.', kind: 'rules' },
  { name: 'Glow-Worm', text: 'A small light that follows you.', kind: 'creatures' },
  { name: 'Long Hooded Lamp', text: 'A lamp with a long hood.', kind: 'gear' },
  { name: 'Turn Order', text: 'Who acts first while the lantern burns.', kind: 'rules' },
  { name: 'Moth Swarm', text: 'Takes its turn after the lantern bearer.', kind: 'creatures' }
]

const RANKING: SearchRanking = {
  aliases: searchAliasTable({
    'Lamp Oil': ['LO', 'how much oil'],
    'Turn Order': ['who goes first']
  }),
  kindBoost: { rules: 4 }
}

function search(query: string, ranking: SearchRanking = RANKING): string[] {
  const parsed = tokenizeSearchQuery(query)
  if (!parsed) return []
  const hits = ENTRIES.flatMap(entry => {
    const nameText = entry.name.toLowerCase()
    // One haystack as matchSearchTokens asks: words split by single spaces, one in front.
    const haystack = ` ${[nameText, searchSquashedName(nameText), entry.text]
      .flatMap(field => searchNameWords(field))
      .join(' ')}`
    const aliases = searchAliases(nameText, ranking.aliases)
    const { matches, usedTypo } = matchSearchTokens(
      parsed.tokens,
      searchNameWords(nameText),
      token => haystack.includes(token) || aliases.some(alias => alias.includes(token))
    )
    if (!matches) return []
    const score = scoreSearchMatch(
      {
        ...parsed,
        nameText,
        usedTypo,
        kind: entry.kind,
        descriptionText: entry.text.toLowerCase()
      },
      ranking
    )
    return [{ name: entry.name, score }]
  })
  return hits.sort((a, b) => b.score - a.score).map(hit => hit.name)
}

describe('tokenizeSearchQuery', () => {
  test('a blank query is null', () => {
    expect(tokenizeSearchQuery('   ')).toBeNull()
  })
  test('filler goes while a naming word is left', () => {
    expect(tokenizeSearchQuery('how does foraging work')).toEqual({
      loweredQuery: 'foraging',
      tokens: ['foraging'],
      rawQuery: 'how does foraging work',
      question: true
    })
    expect(tokenizeSearchQuery('the works')?.tokens).toEqual(['the', 'works'])
  })
  test('a whole question is cut back to its key words', () => {
    expect(tokenizeSearchQuery('What happens when my lantern hits 0 oil?')?.loweredQuery).toBe(
      'lantern 0 oil'
    )
  })
  test('a query of filler alone loses its marks, not its words', () => {
    expect(tokenizeSearchQuery('The Works?')).toEqual({
      loweredQuery: 'the works',
      tokens: ['the', 'works'],
      rawQuery: 'the works?'
    })
    expect(tokenizeSearchQuery('?!')).toBeNull()
  })
  test('quotes and brackets round a word go', () => {
    expect(tokenizeSearchQuery('"glow"')?.tokens).toEqual(['glow'])
    expect(tokenizeSearchQuery('(glow)')?.tokens).toEqual(['glow'])
  })
  test('an opener before a joiner is a name, not a question', () => {
    expect(tokenizeSearchQuery('will of the ancients')?.question).toBeUndefined()
  })
  test('a bracketed number is the value as printed', () => {
    expect(tokenizeSearchQuery('Glow (3)')?.tokens).toEqual(['glow', '3'])
  })
})

describe('word forms and slips', () => {
  test('stems cut endings but keep short words and double s', () => {
    expect(searchWordStem('foraging')).toBe('forag')
    expect(searchWordStem('glass')).toBe('glass')
    expect(searchWordStem('runs')).toBe('runs')
    expect(searchWordStem('allies')).toBe('ally')
    expect(searchWordForm('abilities')).toBe(searchWordForm('ability'))
    expect(searchWordStem('stunned')).toBe('stun')
    expect(searchWordStem('boxes')).toBe('box')
    expect(searchWordStem('carried')).toBe('carry')
    expect(searchWordStem('spelled')).toBe('spell')
    expect(searchWordForm('fire')).not.toBe(searchWordForm('fir'))
    expect(searchWordStem('planes')).toBe('plane')
    expect(searchWordStem('classes')).toBe('class')
    expect(searchWordStem('cases')).toBe('case')
  })
  test('one slip: a letter dropped, added, changed, or two swapped', () => {
    for (const typo of ['lanten', 'lanttern', 'lantarn', 'latnern']) {
      expect(searchOneSlipAway(typo, 'lantern')).toBe(true)
    }
    expect(searchOneSlipAway('latnren', 'lantern')).toBe(false)
  })
  test('a squashed name is its letters and digits', () => {
    expect(searchSquashedName('glow-worm')).toBe('glowworm')
  })
})

describe('ranking', () => {
  test('an exact name leads', () => {
    expect(search('glow')[0]).toBe('Glow')
  })
  test('another form of the name finds it', () => {
    expect(search('forage')[0]).toBe('Foraging')
  })
  test('the squashed name finds a hyphenated one', () => {
    expect(search('glowworm')[0]).toBe('Glow-Worm')
  })
  test('an alias leads, and only with the ranking that names it', () => {
    expect(search('who goes first')[0]).toBe('Turn Order')
    expect(search('LO')[0]).toBe('Lamp Oil')
    expect(search('LO', {})).not.toContain('Lamp Oil')
  })
  test('every token inside the name', () => {
    expect(search('long lamp')[0]).toBe('Long Hooded Lamp')
  })
  test('the name, then a value', () => {
    expect(search('glow 3')[0]).toBe('Glow')
  })
  test("spaces, a full stop and a question's filler do not cost the exact name", () => {
    expect(search('lamp  oil')[0]).toBe('Lamp Oil')
    expect(search('glow.')[0]).toBe('Glow')
    const parsed = tokenizeSearchQuery('what is hit sparks?')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'hit sparks', usedTypo: false })).toBe(97)
  })
  test('the name as typed leads a name its filler hides', () => {
    const parsed = tokenizeSearchQuery('On Edge')
    if (!parsed) throw new Error('blank')
    const on = scoreSearchMatch({ ...parsed, nameText: 'on edge', usedTypo: false })
    expect(on).toBeGreaterThan(scoreSearchMatch({ ...parsed, nameText: 'edge', usedTypo: false }))
  })
  test('a question ending on a name finds the longer name first', () => {
    const parsed = tokenizeSearchQuery('is it on edge?')
    if (!parsed) throw new Error('blank')
    const on = scoreSearchMatch({ ...parsed, nameText: 'on edge', usedTypo: false })
    expect(on).toBeGreaterThan(scoreSearchMatch({ ...parsed, nameText: 'edge', usedTypo: false }))
    expect(on).toBeLessThan(100)
  })
  test('only a question ends on a name: a full stop does not', () => {
    const parsed = tokenizeSearchQuery('lantern oil.')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'oil', usedTypo: false })).toBe(0)
  })
  test('a question of asking words keeps them, not its filler', () => {
    expect(tokenizeSearchQuery('how do i hit')?.tokens).toEqual(['hit'])
  })
  test('a doubled vowel is no doubled letter', () => {
    expect(searchWordStem('freeing')).toBe('free')
  })
  test('another form of a run-together name', () => {
    const parsed = tokenizeSearchQuery('glowworms')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'glow-worm', usedTypo: false })).toBe(82)
  })
  test('a dash between the words of a name typed exactly', () => {
    const parsed = tokenizeSearchQuery('glow — worm')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'glow worm', usedTypo: false })).toBe(100)
  })
  test("a contraction or possessive's 's goes", () => {
    expect(tokenizeSearchQuery("what's a glow worm?")?.tokens).toEqual(['glow', 'worm'])
    expect(tokenizeSearchQuery("lantern's oil")?.tokens).toEqual(['lantern', 'oil'])
  })
  test('a typo of a name with filler in it still scores as the name', () => {
    const parsed = tokenizeSearchQuery('rulez of the road')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'rules of the road', usedTypo: true })).toBe(15)
  })
  test("a name typed without its marks beats another entry's alias", () => {
    const ranking: SearchRanking = { aliases: searchAliasTable({ Hold: ['trim wick'] }) }
    const parsed = tokenizeSearchQuery('trim wick')
    if (!parsed) throw new Error('blank')
    const named = scoreSearchMatch({ ...parsed, nameText: 'trim wick!', usedTypo: false }, ranking)
    expect(named).toBeGreaterThan(
      scoreSearchMatch({ ...parsed, nameText: 'hold', usedTypo: false }, ranking)
    )
  })
  test('a kind boost is capped', () => {
    const facts = {
      loweredQuery: 'q',
      tokens: ['q'],
      nameText: 'x',
      usedTypo: false,
      kind: 'rules'
    }
    expect(scoreSearchMatch(facts, { kindBoost: { rules: 60 } })).toBe(4)
    expect(scoreSearchMatch(facts, { kindBoost: { rules: -50 } })).toBe(0)
    expect(scoreSearchMatch(facts, { kindBoost: { rules: Number.NaN } })).toBe(0)
  })
  test('a bracketed number before a word', () => {
    expect(tokenizeSearchQuery('glow(3)worm')?.tokens).toEqual(['glow', '3', 'worm'])
  })
  test('a hyphenated name typed with spaces is the name', () => {
    const parsed = tokenizeSearchQuery('on edge')
    if (!parsed) throw new Error('blank')
    const score = (nameText: string) => scoreSearchMatch({ ...parsed, nameText, usedTypo: false })
    expect(score('on-edge')).toBe(100)
    expect(score('on-edge')).toBeGreaterThan(score('edge'))
  })
  test("a question keeps a name's own asking words", () => {
    const parsed = tokenizeSearchQuery('what is a hit spark?')
    if (!parsed) throw new Error('blank')
    const score = (nameText: string) => scoreSearchMatch({ ...parsed, nameText, usedTypo: false })
    expect(score('hit sparks')).toBeGreaterThan(score('spark gap'))
  })
  test('an empty query scores nothing; an embedded prose hit sits one under', () => {
    expect(
      scoreSearchMatch({ loweredQuery: '', tokens: [], nameText: 'glow', usedTypo: false })
    ).toBe(0)
    const facts = {
      loweredQuery: 'q',
      tokens: ['q'],
      nameText: 'x',
      usedTypo: false,
      embedded: true
    }
    expect(scoreSearchMatch(facts)).toBe(-1)
    expect(tokenizeSearchQuery('will o the wisp')?.question).toBeUndefined()
    expect(tokenizeSearchQuery('does the glow worm hit hard')?.tokens).toEqual([
      'glow',
      'worm',
      'hard'
    ])
    expect(matchSearchTokens(['lvl11'], ['lvl10'], () => false).matches).toBe(false)
  })
  test('a hyphenated name typed with spaces, then a value', () => {
    const parsed = tokenizeSearchQuery('glow worm 3')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'glow-worm', usedTypo: false })).toBe(80)
  })
  test('a possessive name: typed exactly, and with a value', () => {
    const parsed = tokenizeSearchQuery("keeper's lamp")
    if (!parsed) throw new Error('blank')
    const score = (nameText: string) => scoreSearchMatch({ ...parsed, nameText, usedTypo: false })
    expect(score("keeper's lamp")).toBeGreaterThan(score('keeper lamp'))
    const valued = tokenizeSearchQuery("keeper's lamp 3")
    if (!valued) throw new Error('blank')
    const literal = (token: string) => "keeper's lamp".includes(token)
    expect(
      matchSearchTokens(valued.tokens, searchNameWords("keeper's lamp"), literal).matches
    ).toBe(true)
  })
  test('a one-word name does not end a question that names more', () => {
    const parsed = tokenizeSearchQuery('where is the glow worm?')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'worm', usedTypo: false })).toBeLessThan(90)
  })
  test('an empty query earns no description points', () => {
    const facts = {
      loweredQuery: '',
      tokens: [],
      nameText: 'x',
      usedTypo: false,
      descriptionText: 'abc'
    }
    expect(scoreSearchMatch(facts)).toBe(0)
  })
  test("a question that cuts a name's asking word still finds it, with its value", () => {
    const parsed = tokenizeSearchQuery('what happens when my hit sparks reach 0?')
    if (!parsed) throw new Error('blank')
    const words = searchNameWords('hit sparks')
    const literal = (token: string) => 'hit sparks how hurt you are'.includes(token)
    expect(matchSearchTokens(parsed.tokens, words, literal).matches).toBe(true)
    expect(
      scoreSearchMatch({ ...parsed, nameText: 'hit sparks', usedTypo: false })
    ).toBeGreaterThan(0)
  })
  test('the longer name typed word for word leads the shorter one its key words spell', () => {
    for (const [query, longer, shorter] of [
      ['work order', 'work orders', 'order'],
      ['in the shadow', 'in the shadows', 'shadow']
    ] as const) {
      const parsed = tokenizeSearchQuery(query)
      if (!parsed) throw new Error('blank')
      const long = scoreSearchMatch({ ...parsed, nameText: longer, usedTypo: false })
      const short = scoreSearchMatch({ ...parsed, nameText: shorter, usedTypo: false })
      expect(long).toBeGreaterThan(short)
    }
  })
  test('two words whose forms meet are still two words', () => {
    const spin = tokenizeSearchQuery('spin')
    if (!spin) throw new Error('blank')
    expect(scoreSearchMatch({ ...spin, nameText: 'spine', usedTypo: false })).toBeLessThan(80)
    const explain = ' the explanation'
    expect(matchSearchTokens(['planes'], ['glide'], t => explain.includes(t)).matches).toBe(false)
    const forage = ' foraging for oil'
    expect(matchSearchTokens(['forages'], ['glide'], t => forage.includes(t)).matches).toBe(true)
  })
  test('a word that only ends in s is no plural to the scorer either', () => {
    for (const [query, name] of [
      ['odds', 'odd'],
      ['lens', 'len']
    ] as const) {
      const parsed = tokenizeSearchQuery(query)
      if (!parsed) throw new Error('blank')
      expect(scoreSearchMatch({ ...parsed, nameText: name, usedTypo: false })).toBeLessThan(82)
    }
  })
  test('a token joined by marks lands on the words it joins', () => {
    const haystack = ' on edge rules the glow worms gather'
    const has = (t: string) => haystack.includes(t)
    expect(matchSearchTokens(['on-edge'], ['on', 'edge', 'rules'], has).matches).toBe(true)
    expect(matchSearchTokens(['glow-worm'], ['on', 'edge', 'rules'], has).matches).toBe(true)
    expect(matchSearchTokens(['glow-moth'], ['on', 'edge', 'rules'], has).matches).toBe(false)
    expect(searchSquashedName('Glow-Worm')).toBe('glowworm')
  })
  test('a question names a name with filler, then more words', () => {
    const parsed = tokenizeSearchQuery('what is the keeper of the lamp rule?')
    if (!parsed) throw new Error('blank')
    expect(
      scoreSearchMatch({ ...parsed, nameText: 'keeper of the lamp', usedTypo: false })
    ).toBeGreaterThanOrEqual(80)
  })
  test('an -se plural finds its name like an -x one', () => {
    const cases = tokenizeSearchQuery('cases')
    if (!cases) throw new Error('blank')
    expect(scoreSearchMatch({ ...cases, nameText: 'case file', usedTypo: false })).toBeGreaterThan(
      0
    )
  })
  test('an alias of marks alone is dropped', () => {
    expect(searchAliases('x', searchAliasTable({ X: ['—', '?!', 'ex'] }))).toEqual(['ex'])
  })
  test('a plural finds its own word, never a longer one from its root', () => {
    const storm = 'storm a gale of moths'
    expect(
      matchSearchTokens(['stories'], searchNameWords('storm'), t => storm.includes(t)).matches
    ).toBe(false)
    const glide = 'glide over the planes'
    expect(
      matchSearchTokens(['planes'], searchNameWords('glide'), t => glide.includes(t)).matches
    ).toBe(true)
    const parsed = tokenizeSearchQuery('stories')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'storm', usedTypo: false })).toBeLessThan(20)
  })
  test('a number is never a slip, nor put right', () => {
    expect(matchSearchTokens(['1235'], searchNameWords('rule 1234'), () => false).matches).toBe(
      false
    )
    const literal = (token: string) => 'rule 1234 level 1 glow-worm'.includes(token)
    expect(matchSearchTokens(['rule', '1235'], searchNameWords('rule 1234'), literal).matches).toBe(
      false
    )
    expect(matchSearchTokens(['glow', '7'], searchNameWords('glow-worm'), literal).matches).toBe(
      false
    )
    expect(searchWordStem('status')).toBe('status')
    expect(suggestSearchQuery('glow 2025', ['Glow', 'Edition 2024'])).toBeNull()
  })
  test('a possessive name, typed without its apostrophe', () => {
    expect(searchNameWords("keeper's lamp")).toEqual(['keeper', 'lamp'])
    const parsed = tokenizeSearchQuery('keeper lamp')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: "keeper's lamp", usedTypo: false })).toBe(100)
  })
  test('a doubled letter and a short -ies plural', () => {
    const score = (query: string, nameText: string) => {
      const parsed = tokenizeSearchQuery(query)
      if (!parsed) throw new Error('blank')
      return scoreSearchMatch({ ...parsed, nameText, usedTypo: false })
    }
    expect(score('bluffing', 'bluff')).toBe(82)
    expect(score('buffed', 'buff')).toBe(82)
    expect(score('running', 'run')).toBe(82)
    expect(score('oils', 'oil')).toBe(82)
    expect(score('hitting', 'hit')).toBe(82)
    expect(searchWordStem('species')).toBe('specy')
    expect(searchWordStem('abilities')).toBe('ability')
    const dark = tokenizeSearchQuery('In the Dark')
    if (!dark) throw new Error('blank')
    const exact = scoreSearchMatch({ ...dark, nameText: 'in the dark', usedTypo: false })
    const shorter = scoreSearchMatch({
      ...dark,
      nameText: 'dark',
      usedTypo: false,
      descriptionText: 'the dark hides you',
      matchedFieldCount: 4
    })
    expect(exact).toBeGreaterThan(shorter)
    const edge = tokenizeSearchQuery('is it on edge?')
    if (!edge) throw new Error('blank')
    expect(scoreSearchMatch({ ...edge, nameText: 'on edge', usedTypo: false })).toBeGreaterThan(
      scoreSearchMatch({
        ...edge,
        nameText: 'edge',
        usedTypo: false,
        descriptionText: 'on the edge'
      })
    )
    const slip = scoreSearchMatch({
      loweredQuery: 'glwo',
      tokens: ['glwo'],
      nameText: 'glow',
      usedTypo: true,
      matchedFieldCount: 4
    })
    expect(slip).toBeLessThan(20)
    expect(score('falling damage', 'fall damage')).toBe(82)
    expect(score('zombies', 'zombie')).toBe(82)
    expect(score('controlled', 'control')).toBe(82)
    expect(score('keeper lamp', 'keeper\u2019s lamp')).toBe(100)
    const worm = tokenizeSearchQuery('glow-worm')
    if (!worm) throw new Error('blank')
    expect(
      matchSearchTokens(worm.tokens, searchNameWords('glow worm'), token =>
        'glow worm'.includes(token)
      ).matches
    ).toBe(true)
    expect(score('glow worm', 'Glow Worm')).toBe(100)
    expect(matchSearchTokens(['日本', 'glow'], ['glow'], token => token === 'glow').matches).toBe(
      false
    )
    expect(
      matchSearchTokens(
        ['glow', 'worm', '3'],
        ['glow'],
        token => token === 'glow' || token === 'worm'
      ).matches
    ).toBe(false)
    expect(tokenizeSearchQuery("'s")).toBeNull()
    const lamb = { loweredQuery: 'lamb', tokens: ['lamb'], usedTypo: false }
    const slipped = scoreSearchMatch({ ...lamb, nameText: 'lamp', usedTypo: true })
    const mention = scoreSearchMatch(
      {
        ...lamb,
        nameText: 'moth swarm',
        kind: 'rules',
        matchedFieldCount: 4,
        descriptionText: 'lamb'
      },
      RANKING
    )
    expect(slipped).toBeGreaterThan(mention)
    expect(
      matchSearchTokens(['allies'], ['turn', 'order'], token =>
        'you usually act first'.includes(token)
      ).matches
    ).toBe(false)
    expect(searchWordForm('news')).toBe('news')
    expect(
      matchSearchTokens(['allies'], ['turn'], token =>
        'turn order you help your ally; then'.includes(token)
      ).matches
    ).toBe(true)
    const glowWorm = tokenizeSearchQuery('where is the glow-worm?')
    if (!glowWorm) throw new Error('blank')
    expect(scoreSearchMatch({ ...glowWorm, nameText: 'worm', usedTypo: false })).toBeLessThan(90)
    expect(searchWordForm('odds')).toBe('odds')
    expect(
      matchSearchTokens(['chess'], ['treasure', 'chest'], token => 'treasure chest'.includes(token))
        .usedTypo
    ).toBe(true)
    const glowQ = { loweredQuery: 'glow', tokens: ['glow'], nameText: 'glow', usedTypo: false }
    expect(scoreSearchMatch({ ...glowQ, embedded: true, matchedFieldCount: 3 })).toBeLessThan(
      scoreSearchMatch(glowQ)
    )
    const plainQ = { loweredQuery: 'q', tokens: ['q'], nameText: 'x', usedTypo: false }
    expect(scoreSearchMatch(plainQ, { kindBoost: { '': 4 } })).toBe(0)
    expect(
      scoreSearchMatch({
        loweredQuery: 'lant',
        tokens: ['lant'],
        nameText: 'lantern',
        usedTypo: true
      })
    ).toBeLessThan(20)
    const kl = searchAliasTable({ 'Keeper\u2019s Lamp': ['KL'] })
    expect(searchAliases('keeper\u2019s  lamp', kl)).toEqual(['kl'])
    expect(
      matchSearchTokens(['glow', '3', 'worm'], ['glow', 'worm'], token => token !== '3').matches
    ).toBe(false)
    const nan = { loweredQuery: 'q', tokens: ['q'], nameText: 'x', usedTypo: false }
    expect(scoreSearchMatch({ ...nan, matchedFieldCount: Number.NaN })).toBe(0)
    expect(score('glowworm', 'glow\u2013worm')).toBe(85)
    expect(tokenizeSearchQuery(`${' '.repeat(198)}glow`)?.tokens).toEqual(['glow'])
    const oil = tokenizeSearchQuery('lamp')
    if (!oil) throw new Error('blank')
    const fields = { ...oil, nameText: 'oil lamp', usedTypo: false, matchedFieldCount: 2 }
    expect(scoreSearchMatch({ ...fields, kind: 'rules' }, RANKING)).toBeGreaterThan(
      scoreSearchMatch({ ...fields, kind: 'gear' }, RANKING)
    )
    expect(score('travelled', 'travel')).toBe(82)
    const lamp = tokenizeSearchQuery('long lamp')
    if (!lamp) throw new Error('blank')
    const plain = { ...lamp, nameText: 'long hooded lamp', usedTypo: false }
    expect(
      scoreSearchMatch({ ...plain, descriptionText: 'a long lamp', matchedFieldCount: 3 }, RANKING)
    ).toBeGreaterThan(scoreSearchMatch(plain, RANKING))
    const long = tokenizeSearchQuery(`turn order ${'3 '.repeat(16000)}?`)
    expect(long?.tokens.length).toBeLessThan(120)
    const lantren = scoreSearchMatch({
      loweredQuery: 'lantren',
      tokens: ['lantren'],
      nameText: 'lantern bearer',
      usedTypo: true,
      matchedFieldCount: 4,
      descriptionText: 'lantren'
    })
    expect(lantren).toBeLessThan(0)
    expect(score('a lamp', 'a')).toBeLessThan(80)
    expect(
      matchSearchTokens(['tried'], ['entry'], token => 'entry in the country'.includes(token))
        .matches
    ).toBe(false)
    expect(matchSearchTokens(['fire'], ['fir'], () => false).matches).toBe(false)
    expect(score('caf', 'café')).toBe(50)
    expect(
      matchSearchTokens(['hitting'], ['snow'], token => 'snow white'.includes(token)).matches
    ).toBe(false)
    expect(matchSearchTokens(['buses'], ['bus'], token => 'bus'.includes(token)).matches).toBe(true)
    const prose = {
      loweredQuery: 'x',
      tokens: ['x'],
      nameText: 'y',
      usedTypo: false,
      matchedFieldCount: 4
    }
    expect(scoreSearchMatch({ ...prose, kind: 'rules' }, RANKING)).toBeGreaterThan(
      scoreSearchMatch(prose, RANKING)
    )
    expect(scoreSearchMatch({ ...prose, kind: 'rules' }, RANKING)).toBeLessThan(20)
    expect(scoreSearchMatch({ ...prose, embedded: true }, RANKING)).toBeLessThan(
      scoreSearchMatch({ ...prose, kind: 'gear' }, RANKING)
    )
    const will = tokenizeSearchQuery('will my lantern burn out?')
    if (!will) throw new Error('blank')
    expect(scoreSearchMatch({ ...will, nameText: 'will', usedTypo: false })).toBeLessThan(80)
    expect(suggestSearchQuery('runs', ['Run', 'Rune'])).toBeNull()
    expect(score('tar', 'tarry')).toBe(score('tar', 'tar pit'))
    expect(score('glow-worm', 'glow worm')).toBe(100)
    expect(tokenizeSearchQuery('what does reach mean?')?.tokens).toEqual(['reach'])
    expect(matchSearchTokens(['7', 'glow'], ['glow'], token => token === 'glow').matches).toBe(
      false
    )
    expect(matchSearchTokens(['running'], ['run'], token => 'run'.includes(token)).matches).toBe(
      true
    )
    expect(score('spies', 'spy')).toBe(82)
    for (const [query, name] of [
      ['carries', 'carry'],
      ['worries', 'worry'],
      ['moving', 'move'],
      ['firing', 'fire'],
      ['spied', 'spy']
    ] as const) {
      expect(score(query, name)).toBe(82)
    }
    expect(score('is hit sparks 3?', 'hit sparks')).toBeGreaterThan(
      score('is hit sparks 3?', 'sparks')
    )
    const asked = 'what happens when my hit sparks reach 0?'
    expect(score(asked, 'hit sparks')).toBeGreaterThan(score(asked, 'sparks'))
    const lit = 'what happens on a lit hit?'
    expect(score(lit, 'lit hit')).toBeGreaterThan(score(lit, 'lit'))
    expect(score('what is my glow at 3?', 'glow')).toBeGreaterThan(90)
  })
  test('a mark is not filler', () => {
    const parsed = tokenizeSearchQuery('dark.')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'in the dark', usedTypo: false })).toBe(25)
  })
  test('a value after a punctuated name', () => {
    const glow = tokenizeSearchQuery('glow-worm 3')
    if (!glow) throw new Error('blank')
    const literal = (token: string) => 'glow-worm a small light'.includes(token)
    expect(matchSearchTokens(glow.tokens, searchNameWords('glow-worm'), literal).matches).toBe(true)
    const firm = tokenizeSearchQuery('trim wick 2')
    if (!firm) throw new Error('blank')
    expect(scoreSearchMatch({ ...firm, nameText: 'trim wick!', usedTypo: false })).toBe(80)
  })
  test('a word of marks alone is no token, and a quote hides no question', () => {
    expect(tokenizeSearchQuery('glow — worm')?.tokens).toEqual(['glow', 'worm'])
    expect(tokenizeSearchQuery('"how does foraging work')?.question).toBe(true)
    expect(tokenizeSearchQuery('how many lamp oil do i need?')?.tokens).toEqual(['lamp', 'oil'])
  })
  test('a typo never takes the word-form tier', () => {
    const fir = scoreSearchMatch({
      loweredQuery: 'fire',
      tokens: ['fire'],
      nameText: 'fir',
      usedTypo: true
    })
    const prefix = scoreSearchMatch({
      loweredQuery: 'fire',
      tokens: ['fire'],
      nameText: 'fireball',
      usedTypo: false
    })
    expect(fir).toBeLessThan(prefix)
  })
  test('a question ends on a hyphenated name, never on a filler name', () => {
    const parsed = tokenizeSearchQuery('where is the glow worm?')
    if (!parsed) throw new Error('blank')
    const score = (nameText: string) => scoreSearchMatch({ ...parsed, nameText, usedTypo: false })
    expect(score('glow-worm')).toBeGreaterThan(score('worm'))
    const hyphened = tokenizeSearchQuery('where is the glow-worm?')
    if (!hyphened) throw new Error('blank')
    expect(scoreSearchMatch({ ...hyphened, nameText: 'glow worm', usedTypo: false })).toBe(97)
    const how = tokenizeSearchQuery('how does foraging work?')
    if (!how) throw new Error('blank')
    expect(scoreSearchMatch({ ...how, nameText: 'work', usedTypo: false })).toBeLessThan(90)
  })
  test('a kind boost never lifts a hit over a name tier', () => {
    const parsed = tokenizeSearchQuery('edge')
    if (!parsed) throw new Error('blank')
    const exact = scoreSearchMatch(
      { ...parsed, nameText: 'edge', usedTypo: false, kind: 'rules' },
      RANKING
    )
    expect(exact).toBe(100)
    const q = tokenizeSearchQuery('is it on edge?')
    if (!q) throw new Error('blank')
    const fire = scoreSearchMatch(
      { ...q, nameText: 'edge', usedTypo: false, kind: 'rules' },
      RANKING
    )
    expect(
      scoreSearchMatch({ ...q, nameText: 'on edge', usedTypo: false }, RANKING)
    ).toBeGreaterThan(fire)
  })
  test('could opens a question and is cut from it', () => {
    expect(tokenizeSearchQuery('could lantern burn bright')).toMatchObject({
      tokens: ['lantern', 'burn', 'bright'],
      question: true
    })
  })
  test('an alias is spaced as a query is', () => {
    const table = searchAliasTable({ 'Turn Order': [' Who  goes first? '] })
    expect(searchAliases('turn order', table)).toEqual(['who goes first'])
  })
  test('one word is not a name of filler and that word', () => {
    const parsed = tokenizeSearchQuery('dark')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'in the dark', usedTypo: false })).toBe(25)
  })
  test("typo forgiveness skips a name's filler", () => {
    expect(matchSearchTokens(['then'], ['rules', 'of', 'the', 'road'], () => false).matches).toBe(
      false
    )
  })
  test('a name ending in a mark, typed exactly', () => {
    const parsed = tokenizeSearchQuery('Trim Wick!')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'trim wick!', usedTypo: false })).toBe(100)
  })
  test("a question's own words make no name prefix", () => {
    const parsed = tokenizeSearchQuery('what should i do with oil?')
    if (!parsed) throw new Error('blank')
    expect(scoreSearchMatch({ ...parsed, nameText: 'shoulder bash', usedTypo: false })).toBe(0)
  })
  test('a value after a name with filler in it', () => {
    const parsed = tokenizeSearchQuery('rules of the road 3')
    if (!parsed) throw new Error('blank')
    const words = searchNameWords('rules of the road')
    expect(
      matchSearchTokens(parsed.tokens, words, token => 'rules of the road'.includes(token)).matches
    ).toBe(true)
  })
  test('a question ending in ?! is a question', () => {
    expect(tokenizeSearchQuery('my lantern hits 0 oil?!')?.tokens).toEqual(['lantern', '0', 'oil'])
  })
  test('a query of filler alone is no name', () => {
    for (const query of ['how does it work?', 'the works?', 'the  works']) {
      const parsed = tokenizeSearchQuery(query)
      if (!parsed) throw new Error('blank')
      expect(scoreSearchMatch({ ...parsed, nameText: 'moth swarm', usedTypo: false })).toBe(0)
    }
  })
  test('the whole name in another form beats a shorter name and more words', () => {
    expect(search('glow worms')[0]).toBe('Glow-Worm')
    const parsed = tokenizeSearchQuery('rule of the road')
    if (!parsed) throw new Error('blank')
    // Every typed word, filler too, is the name's: it ranks with the cut readings.
    expect(
      scoreSearchMatch({ ...parsed, nameText: 'rules of the road', usedTypo: false })
    ).toBeGreaterThan(scoreSearchMatch({ ...parsed, nameText: 'road', usedTypo: false }))
  })
  test('a typo of the name finds it, under literal hits', () => {
    expect(search('glwo')[0]).toBe('Glow')
    const typo = scoreSearchMatch({
      loweredQuery: 'glwo',
      tokens: ['glwo'],
      nameText: 'glow',
      usedTypo: true
    })
    const prefix = scoreSearchMatch({
      loweredQuery: 'glo',
      tokens: ['glo'],
      nameText: 'glow',
      usedTypo: false
    })
    expect(typo).toBeLessThan(prefix)
  })
  test('typo forgiveness is name-only', () => {
    expect(search('wikcs')).toEqual([])
  })
  test('a rules kind comes first on a prose-only hit', () => {
    expect(search('lantern')[0]).toBe('Turn Order')
    expect(search('lantern', {})[0]).not.toBe('Turn Order')
    expect(search('turn')[0]).toBe('Turn Order')
  })
  test('an embedded entry ranks one under its owner and takes no boost', () => {
    const facts = {
      loweredQuery: 'dark',
      tokens: ['dark'],
      nameText: 'dark tower',
      usedTypo: false,
      kind: 'rules'
    }
    expect(scoreSearchMatch({ ...facts, embedded: true }, RANKING)).toBe(
      scoreSearchMatch({ ...facts, kind: 'gear' }, RANKING) - 1
    )
  })
  test('a query of marks alone names nothing', () => {
    expect(
      scoreSearchMatch({ loweredQuery: '?!', tokens: ['?!'], nameText: '→', usedTypo: false })
    ).toBe(0)
  })
  test('a name that lowers to __proto__ keeps its aliases', () => {
    const table = searchAliasTable(JSON.parse('{"__proto__":["x"]}'))
    expect(searchAliases('__proto__', table)).toEqual(['x'])
  })
  test('names that lower alike keep every alias', () => {
    const table = searchAliasTable({ 'Lamp Oil': ['LO'], 'lamp oil': ['Fuel'] })
    expect(searchAliases('lamp oil', table)).toEqual(['lo', 'fuel'])
  })
  test('a kind boost from the prototype is never read', () => {
    const facts = {
      loweredQuery: 'q',
      tokens: ['q'],
      nameText: 'x',
      usedTypo: false,
      kind: 'constructor'
    }
    expect(scoreSearchMatch(facts, RANKING)).toBe(0)
    expect(searchAliases('constructor', searchAliasTable({}))).toEqual([])
  })
})

describe('suggestSearchQuery', () => {
  const names = ENTRIES.map(entry => entry.name)
  test('puts each unknown word right from the names', () => {
    expect(suggestSearchQuery('long hoodd lamp', names)).toBe('long hooded lamp')
    expect(suggestSearchQuery('forraging', names)).toBe('foraging')
  })
  test('fixes one slipped word rather than joining it to a known one', () => {
    expect(suggestSearchQuery('glow strom', [...names, 'Storm', 'Glowstorm'])).toBe('glow storm')
  })
  test('joins a split name', () => {
    expect(suggestSearchQuery('moon wikc', [...names, 'Moonwick'])).toBe('moonwick')
  })
  test('joins a split name beside a known word when the slip has no fix of its own', () => {
    expect(suggestSearchQuery('moon wikkc', ['Moonwick', 'Moon Altar'])).toBe('moonwick')
  })
  test('a value after a name is never joined to it', () => {
    expect(suggestSearchQuery('glow 3', names)).toBeNull()
    expect(suggestSearchQuery('glwo 3', names)).toBe('glow 3')
  })
  test('null when every word is known', () => {
    expect(suggestSearchQuery('glow', names)).toBeNull()
  })
})
