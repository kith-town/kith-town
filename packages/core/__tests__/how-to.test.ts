import { describe, expect, test } from 'bun:test'
import type { HowTo } from '../src/how-to'
import {
  howToArticleHtml,
  howToNavHtml,
  howToHref,
  howToIndexHtml,
  howToLinks,
  howToProblems,
  howToTopic,
  howToTopicHtml,
  stopSignTopic
} from '../src/how-to'
import { kithTopic } from '../src/kith'

const howTo: HowTo = {
  href: '/how-to-use/',
  groups: { playing: 'Playing', running: 'Running', everyone: 'Everyone' },
  topics: [
    stopSignTopic({
      gm: 'GM',
      where: 'in the corner of the page',
      told: 'Every screen says so.',
      action: { label: 'Open your campaigns', href: '/campaigns/' }
    }),
    {
      slug: 'join',
      title: 'Join <a> campaign',
      summary: 'Open the link.',
      group: 'playing',
      lede: 'Ask for **the link**, then see [the sign](/how-to-use/the-stop-sign/).',
      steps: [{ title: 'Open it', text: 'Then [sign in](/sign-in/?a=1&b=2).' }],
      lists: [{ heading: 'You need', items: ['A & B'] }],
      notes: ['A note.'],
      action: { label: 'Go', href: '/campaigns/' }
    }
  ]
}

describe('How to use', () => {
  test('addresses follow the site’s own closing slash', () => {
    expect(howToHref(howTo, 'join')).toBe('/how-to-use/join/')
    expect(howToHref({ ...howTo, href: '/how-to-use' }, 'join')).toBe('/how-to-use/join')
  })

  test('the front page lists topics by group, and leaves out a group with none', () => {
    const html = howToIndexHtml(howTo)
    expect(html.indexOf('Playing')).toBeLessThan(html.indexOf('Everyone'))
    expect(html).not.toContain('Running')
    expect(html).toContain('Join &lt;a&gt; campaign')
  })

  test('a topic’s page marks itself, escapes its words, and names what is next', () => {
    const html = howToTopicHtml(howTo, 'join')
    expect(html).toContain('href="/how-to-use/join/" aria-current="page"')
    expect(html).toContain('<strong>the link</strong>')
    expect(html).toContain('<a href="/sign-in/?a=1&amp;b=2">sign in</a>')
    expect(html).toContain('A &amp; B')
    expect(html).toContain('Next: <a href="/how-to-use/the-stop-sign/">The Stop Sign</a>')
    expect(howToTopicHtml(howTo, 'the-stop-sign')).not.toContain('Next:')
  })

  test('a site with a side of its own draws the words and the topic list apart', () => {
    const article = howToArticleHtml(howTo, 'join')
    const nav = howToNavHtml(howTo, 'join')
    expect(article).not.toContain('<nav')
    expect(nav).toStartWith('<nav class="st-how-to-nav"')
    expect(nav.match(/aria-current/g)).toHaveLength(1)
    const whole = howToTopicHtml(howTo, 'join')
    expect(whole).toContain(
      article.slice(article.indexOf('<article'), article.lastIndexOf('</div>'))
    )
    expect(whole).toContain(nav.slice(nav.indexOf('<p>')))
    expect(howToNavHtml(howTo)).not.toContain('aria-current')
  })

  test('refuses a topic it does not have and a link it cannot carry', () => {
    expect(howToTopic(howTo, 'nope')).toBeUndefined()
    expect(() => howToTopicHtml(howTo, 'nope')).toThrow('no topic "nope"')
    const [sign, join] = howTo.topics
    if (!sign || !join) throw new Error('unreachable')
    for (const href of ['javascript:x', '//evil.example', '/\\evil.example', 'http://x.example']) {
      const bad = { ...howTo, topics: [sign, { ...join, notes: [`[x](${href})`] }] }
      expect(() => howToTopicHtml(bad, 'join')).toThrow('not a link')
      expect(howToProblems(bad)).toEqual([`"${href}" is no link it can carry`])
    }
  })

  test('the Stop Sign says only who runs the game is told', () => {
    const topic = stopSignTopic({
      gm: 'Mediator',
      where: 'here',
      told: 'It pauses.',
      action: { label: 'Go', href: '/campaigns/' }
    })
    expect(topic.summary).toBe('Pause the game. Only the Mediator learns who asked.')
    expect(topic.steps?.at(-1)).toEqual({
      text: 'Your Mediator is told it was you. Nobody else is.'
    })
    const html = howToTopicHtml({ ...howTo, topics: [topic] }, topic.slug)
    expect(html).toContain('<li><p>The game pauses. It pauses.</p></li>')
  })

  test('names every link once, and what is wrong with the data', () => {
    expect(howToLinks(howTo)).toEqual([
      '/campaigns/',
      '/how-to-use/the-stop-sign/',
      '/sign-in/?a=1&b=2'
    ])
    expect(howToProblems(howTo)).toEqual([])
    const [sign, join] = howTo.topics
    if (!sign || !join) throw new Error('unreachable')
    expect(howToProblems({ ...howTo, topics: [join, { ...join, slug: 'Join Up' }] })).toEqual([
      '"Join Up" is no slug',
      '"/how-to-use/the-stop-sign/" is no topic'
    ])
    expect(howToProblems({ ...howTo, topics: [sign, sign] })).toEqual([
      'two topics at "the-stop-sign"'
    ])
  })

  test('a game site’s page on Kith.town names the site and links the account', () => {
    const topic = kithTopic({
      site: 'Ex.town',
      keeps: ['Your sheets'],
      action: { label: 'Go', href: '/campaigns/' }
    })
    const html = howToTopicHtml({ ...howTo, topics: [topic] }, 'kith-town')
    expect(html).toContain('On Ex.town')
    expect(html).toContain('href="https://kith.town/account"')
  })
})
