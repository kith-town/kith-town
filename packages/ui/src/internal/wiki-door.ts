// How <st-wiki> (../kith/wiki.ts) reaches its site, and what every part of it is given.
import type { WikiAnswers, WikiAsk, WikiAsks, WikiPage, WikiWriting } from '@kithtown/core/kith'

/** The site's way to a campaign's wiki. Each throws an Error whose message is for the reader. */
export interface WikiDoor {
  readonly ask: <Act extends keyof WikiAsks>(
    ask: { readonly act: Act } & WikiAsks[Act]
  ) => Promise<WikiAnswers[Act]>
  /** Keeps a picture, and answers where it is served. */
  readonly picture: (file: Blob) => Promise<string>
}

/** What Kith.town, or the site before it, wouldn't do: `status` as it answered. */
export class WikiRefusal extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const AWAY = 'Kith.town can’t be reached just now. Try again in a moment.'

/**
 * The door at one address of the site's own, where `answerKithWiki` (`kithtown/kith/worker`)
 * answers. Keep the one while the campaign is the same: another door is another wiki.
 */
export function wikiDoor(url: string): WikiDoor {
  const send = async (body: BodyInit, type: string): Promise<unknown> => {
    let answer: Response
    try {
      answer = await fetch(url, { method: 'POST', headers: { 'content-type': type }, body })
    } catch {
      throw new WikiRefusal(AWAY, 0)
    }
    const said = (await answer.json().catch(() => null)) as {
      wiki?: unknown
      errorMessage?: unknown
    } | null
    if (answer.ok && said?.wiki !== undefined) return said.wiki
    const why = said?.errorMessage
    throw new WikiRefusal(typeof why === 'string' && why ? why : AWAY, answer.status)
  }
  return {
    ask: async ask =>
      (await send(JSON.stringify(ask satisfies WikiAsk | object), 'application/json')) as never,
    picture: async file => {
      const small = await smaller(file).catch(() => file)
      return ((await send(small, small.type)) as { url: string }).url
    }
  }
}

/** The longest side of a picture worth keeping: it is shown at 240px, on screens of up to four dots to one. */
const PICTURE_PX = 1200

async function smaller(file: Blob): Promise<Blob> {
  // One that moves would stop.
  if (file.type === 'image/gif') return file
  const picture = await createImageBitmap(file)
  const scale = PICTURE_PX / Math.max(picture.width, picture.height)
  if (scale >= 1 && file.size < 500_000) return file
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(picture.width * Math.min(1, scale))
  canvas.height = Math.round(picture.height * Math.min(1, scale))
  canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/webp', 0.85))
  // A browser that can't write WebP gives a PNG, which can be bigger than what it began with.
  return blob && blob.size < file.size ? blob : file
}

export const whyOf = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : AWAY

/** What is being written, whole: only its GM sends the last two. */
export type WikiWords = Required<WikiWriting>
/** The save some words began from, and the body as the writer was given it. */
export interface WikiBase {
  readonly id: string
  readonly version: string
  readonly notesVersion?: string
  readonly body: string
}
/** Words not saved yet. */
export interface WikiDraft {
  readonly words: WikiWords
  readonly base: WikiBase | null
  /** Filled in from something of the site's: what to call it. */
  readonly filled?: string
  /** Somebody has written in it since. */
  readonly touched?: boolean
}

export const NO_WORDS: WikiWords = {
  title: '',
  kind: 'npc',
  summary: '',
  body: '',
  pictureUrl: null,
  gmNotes: '',
  hidden: false
}

export const wordsOf = (page: WikiPage): WikiWords => ({
  title: page.title,
  kind: page.kind,
  summary: page.summary,
  body: page.body,
  pictureUrl: page.pictureUrl,
  gmNotes: page.gmNotes ?? '',
  hidden: page.hidden
})

export const baseOf = (page: WikiPage): WikiBase => ({
  id: page.id,
  version: page.version,
  body: page.body,
  ...(page.notesVersion === null ? {} : { notesVersion: page.notesVersion })
})

/** Whether two say the same: Kith.town trims what it saves. */
export const sameWords = (a: WikiWords, b: WikiWords): boolean =>
  (Object.keys(b) as (keyof WikiWords)[]).every(
    key => String(a[key]).trim() === String(b[key]).trim()
  )

/** Where a draft is kept: by a page's id, or a new one's title so far. No id begins with a `+`. */
export const draftOf = (drafts: string, page: WikiPage | undefined, title = ''): string =>
  `wiki:${drafts}/${page ? page.id : `+${title}`}`

/** "Dec 3, 2026", and the hour where two on a day are told apart. */
export const dateOf = (at: number, hour = false): string =>
  new Date(at * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(hour ? { hour: 'numeric', minute: '2-digit' } : {})
  })
