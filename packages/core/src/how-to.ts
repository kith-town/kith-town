// A site's "How to use" section: short pages on using the site, one topic each,
// sorted by who is reading. The site writes the words as data (`HowTo`) and puts
// its own heading over what `howToIndexHtml` and `howToTopicHtml` return, so every
// site's section has the same shape in its own look (`@kithtown/ui/how-to.css`).
//
// These pages say how to use a site, never a game's rules: they link to those.
// The topic every site shares is `stopSignTopic`; Kith.town's side is in ./kith.

/** Who a topic is for. The section lists its topics under these, in this order. */
const HOW_TO_GROUPS = ['playing', 'running', 'everyone'] as const
export type HowToGroup = (typeof HOW_TO_GROUPS)[number]

/**
 * One topic, a page of its own. `lede`, `text`, `items` and `notes` may hold
 * `**bold**` and `[label](/path)`; anything else is plain text.
 */
export interface HowToTopic {
  /** Its address inside the section: `join-a-campaign`. */
  readonly slug: string
  readonly title: string
  /** One line under its name in the section's list. */
  readonly summary: string
  readonly group: HowToGroup
  /** The answer in a sentence or two, before any steps. `''` where the lists say it all. */
  readonly lede: string
  readonly steps?: readonly { readonly title: string; readonly text: string }[] | undefined
  /** Side by side where there is room: what they see, what only you see. */
  readonly lists?:
    | readonly { readonly heading: string; readonly items: readonly string[] }[]
    | undefined
  readonly notes?: readonly string[] | undefined
  /** The button at its foot, to the thing it describes. */
  readonly action: { readonly label: string; readonly href: string }
}

/** A site's whole section. */
export interface HowTo {
  /** The section's address, as the site writes its addresses: `/how-to-use/` or `/how-to-use`. */
  readonly href: string
  /** What the site calls each group: "If you’re the Mediator". */
  readonly groups: Readonly<Record<HowToGroup, string>>
  readonly topics: readonly HowToTopic[]
}

/** A topic's address, with a closing slash when the section's own has one. */
export function howToHref(howTo: HowTo, slug: string): string {
  const slash = howTo.href.endsWith('/')
  return `${slash ? howTo.href : `${howTo.href}/`}${slug}${slash ? '/' : ''}`
}

/** The topic at `slug`, or undefined. */
export function howToTopic(howTo: HowTo, slug: string): HowToTopic | undefined {
  return howTo.topics.find(topic => topic.slug === slug)
}

const escapeHtml = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

const LINK = /\[([^\][]+)\]\(([^()\s]+)\)/g
/** An address on this site, a place on the page, or another site over https. */
const SAFE_HREF = /^(?:\/(?![/\\])|#|https:\/\/)/

function hrefOf(href: string): string {
  if (!SAFE_HREF.test(href)) throw new TypeError(`How to use: not a link it can carry: ${href}`)
  return escapeHtml(href)
}

function inline(text: string): string {
  return escapeHtml(text)
    .replace(LINK, (_all, label: string, href: string) => {
      // Escaped once already, with the text around it.
      if (!SAFE_HREF.test(href)) throw new TypeError(`How to use: not a link it can carry: ${href}`)
      return `<a href="${href}">${label}</a>`
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
}

/** The topics in the order the section lists them: by group, then as written. */
function inOrder(howTo: HowTo): HowToTopic[] {
  return HOW_TO_GROUPS.flatMap(group => howTo.topics.filter(topic => topic.group === group))
}

function groupsOf(howTo: HowTo): { name: string; topics: HowToTopic[] }[] {
  return HOW_TO_GROUPS.map(group => ({
    name: howTo.groups[group],
    topics: howTo.topics.filter(topic => topic.group === group)
  })).filter(({ topics }) => topics.length > 0)
}

/** The section's front page, under the site's own heading: every topic, by who it is for. */
export function howToIndexHtml(howTo: HowTo): string {
  const groups = groupsOf(howTo).map(
    ({ name, topics }) =>
      `<section class="st-how-to-group"><h2>${escapeHtml(name)}</h2><ul>${topics
        .map(
          topic =>
            `<li><a href="${hrefOf(howToHref(howTo, topic.slug))}">${escapeHtml(topic.title)}</a><p>${inline(topic.summary)}</p></li>`
        )
        .join('')}</ul></section>`
  )
  return `<div class="st-how-to-index">${groups.join('')}</div>`
}

/**
 * One topic's page, under the site's own heading: its words, then the topic list (beside them
 * where there is room). A site whose pages have a side of their own puts `howToArticleHtml` on
 * the page and `howToNavHtml` in the side.
 */
export function howToTopicHtml(howTo: HowTo, slug: string): string {
  return `<div class="st-how-to-topic">${articleOf(howTo, slug)}<nav aria-label="How to use">${listOf(howTo, slug)}</nav></div>`
}

/** One topic's words alone, for a page that has the topic list in its side. */
export function howToArticleHtml(howTo: HowTo, slug: string): string {
  return `<div class="st-how-to-topic">${articleOf(howTo, slug)}</div>`
}

/** The topic list alone, for a page's side, with the topic at `slug` marked. It wears the side's own roles. */
export function howToNavHtml(howTo: HowTo, slug?: string): string {
  return `<nav class="st-how-to-nav" aria-label="How to use">${listOf(howTo, slug)}</nav>`
}

function listOf(howTo: HowTo, slug: string | undefined): string {
  return groupsOf(howTo)
    .map(
      ({ name, topics }) =>
        `<p>${escapeHtml(name)}</p><ul>${topics
          .map(
            one =>
              `<li><a href="${hrefOf(howToHref(howTo, one.slug))}"${one.slug === slug ? ' aria-current="page"' : ''}>${escapeHtml(one.title)}</a></li>`
          )
          .join('')}</ul>`
    )
    .join('')
}

function articleOf(howTo: HowTo, slug: string): string {
  const ordered = inOrder(howTo)
  const at = ordered.findIndex(topic => topic.slug === slug)
  const topic = ordered[at]
  if (!topic) throw new RangeError(`How to use has no topic "${slug}"`)
  const next = ordered[at + 1]
  const steps = topic.steps?.length
    ? `<ol class="st-how-to-steps">${topic.steps
        .map(step => `<li><strong>${inline(step.title)}</strong><p>${inline(step.text)}</p></li>`)
        .join('')}</ol>`
    : ''
  const lists = topic.lists?.length
    ? `<div class="st-how-to-lists">${topic.lists
        .map(
          ({ heading, items }) =>
            `<section><h2>${escapeHtml(heading)}</h2><ul>${items.map(item => `<li>${inline(item)}</li>`).join('')}</ul></section>`
        )
        .join('')}</div>`
    : ''
  const notes = (topic.notes ?? []).map(note => `<p>${inline(note)}</p>`).join('')
  const onward = next
    ? `<span>Next: <a href="${hrefOf(howToHref(howTo, next.slug))}">${escapeHtml(next.title)}</a></span>`
    : ''
  return `<article>${topic.lede ? `<p class="st-how-to-lede">${inline(topic.lede)}</p>` : ''}${steps}${lists}${notes}<p class="st-how-to-foot"><a class="st-how-to-action" href="${hrefOf(topic.action.href)}">${escapeHtml(topic.action.label)}</a>${onward}</p></article>`
}

/**
 * Every address the section links to outside itself, for the site's test that none
 * of them has gone.
 */
export function howToLinks(howTo: HowTo): string[] {
  const found = howTo.topics.flatMap(topic => [
    topic.action.href,
    ...[
      topic.summary,
      topic.lede,
      ...(topic.steps ?? []).map(step => step.text),
      ...(topic.lists ?? []).flatMap(({ items }) => items),
      ...(topic.notes ?? [])
    ].flatMap(text => [...text.matchAll(LINK)].map(match => match[2] ?? ''))
  ])
  return [...new Set(found)].sort()
}

/** What is wrong with a section's data, a line each: for the site's test. */
export function howToProblems(howTo: HowTo): string[] {
  const problems: string[] = []
  const seen = new Set<string>()
  for (const topic of howTo.topics) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(topic.slug)) problems.push(`"${topic.slug}" is no slug`)
    if (seen.has(topic.slug)) problems.push(`two topics at "${topic.slug}"`)
    seen.add(topic.slug)
  }
  const inside = howTo.href.replace(/\/$/, '')
  for (const href of howToLinks(howTo)) {
    if (!SAFE_HREF.test(href)) problems.push(`"${href}" is no link it can carry`)
    if (href.startsWith(`${inside}/`)) {
      const slug = href.slice(inside.length + 1).replace(/[/#?].*$/, '')
      if (slug && !seen.has(slug)) problems.push(`"${href}" is no topic`)
    }
  }
  return problems
}

interface StopSignTopicOptions {
  /** What the site calls who runs the game: "GM", "Mediator". */
  readonly gm: string
  /** The sign's name as the site writes it: "stop sign", "Stop Sign". */
  readonly sign?: string | undefined
  /** Where it is: "in the corner of your campaign’s page". */
  readonly where: string
  /** What the others get: "Everyone’s screen says the game is paused." */
  readonly told: string
  readonly action: HowToTopic['action']
}

/**
 * The stop sign, the same promise on every site: anyone may press it, and only
 * the campaign's GM learns who did.
 */
export function stopSignTopic({
  gm,
  sign = 'Stop Sign',
  where,
  told,
  action
}: StopSignTopicOptions): HowToTopic {
  return {
    slug: 'the-stop-sign',
    title: `The ${sign}`,
    summary: `Pause the game. Only the ${gm} learns who asked.`,
    group: 'everyone',
    lede: `Anyone in the game can pause it, at any time, for any reason. You never have to say why.`,
    steps: [
      {
        title: `Press the ${sign}.`,
        text: `It’s ${where}. It asks once, so a stray tap does nothing.`
      },
      { title: 'The game pauses.', text: `${told} It doesn’t say who pressed it.` },
      {
        title: `Your ${gm} is told it was you.`,
        text: 'Nobody else is.'
      }
    ],
    notes: [`**Take the time you need.** Your ${gm} or the person who pressed it can resume play.`],
    action
  }
}
