import { Ghost } from '@kithtown/ui/react/ghost'
import { type CSSProperties, type ReactNode, useCallback, useLayoutEffect, useState } from 'react'
import type { Held } from '@kithtown/ui/react/held'
import { heightOf, keepHeight, type HeldPart } from '../was-signed-in.ts'

/** How long a wait goes on before its bars show, so a quick page never flashes them. */
const LATE_MS = 500

let since = 0
let ended = Number.NEGATIVE_INFINITY
let standing = 0

/**
 * The bars' delay. One wait often follows another (who is here, then the page's own answers), each
 * with its own ghosts: the next ones carry on from the first, so the bars never blink between them.
 */
function useGhostDelay(): CSSProperties {
  const [delay] = useState(() => {
    const now = performance.now()
    if (standing === 0 && now - ended > 100) since = now
    return Math.max(0, LATE_MS - (now - since))
  })
  useLayoutEffect(() => {
    standing += 1
    return () => {
      standing -= 1
      ended = performance.now()
    }
  }, [])
  return { '--st-ghost-delay': `${Math.round(delay)}ms` } as CSSProperties
}

/** What a page's own part looks like: days of sessions, campaign cards, or something to read. */
type Shape = 'rows' | 'cards' | 'words'

const three = [0, 1, 2]

/**
 * What stands where a page's parts will be until they are in: their frames at once, and soft bars
 * for their words after half a second. A screen reader hears "Loading…" once, from the first.
 */
function PageGhosts({ of }: { of: Shape }) {
  const delay = useGhostDelay()
  const said = (n: number) => (n === 0 ? {} : { label: '' })
  return (
    <div className={of === 'cards' ? 'st-ghosts grid' : 'st-ghosts stack'} style={delay}>
      {of === 'words' ? (
        <Ghost heading lines={6} />
      ) : of === 'cards' ? (
        three.map(n => (
          <div key={n} className="panel ghost-card">
            <Ghost heading lines={3} {...said(n)} />
          </div>
        ))
      ) : (
        three.map(n => (
          <div key={n} className="panel ghost-row">
            <Ghost heading lines={3} {...said(n)} />
            <Ghost box label="" />
          </div>
        ))
      )}
    </div>
  )
}

/** A page's ghosts while its parts are held (@kithtown/ui/held.css), and nothing once they show. */
export function Ghosts({ when, of = 'rows' }: { when: Held; of?: Shape }) {
  return when['data-waiting'] === 'held' ? <PageGhosts of={of} /> : null
}

/** The part of a page nothing is known of yet, under what stands on it whoever is here. */
export function GhostMain({ of, children }: { of?: Shape; children?: ReactNode }) {
  const held = { 'aria-busy': true, 'data-waiting': 'held' } as const
  return (
    <div className="stack halves-main nobody-yet" {...held}>
      {children}
      <Ghosts when={held} {...(of ? { of } : {})} />
    </div>
  )
}

/** A side's words that aren't known yet. */
export function GhostLines() {
  return (
    <div className="ghost-lines" style={useGhostDelay()}>
      <Ghost label="" />
    </div>
  )
}

/** One box the size of what will stand there. */
export function GhostBox({ width, className }: { width: number; className?: string }) {
  const delay = useGhostDelay()
  return (
    <span
      className={className ? `ghost-box ${className}` : 'ghost-box'}
      style={{ ...delay, '--st-ghost-width': `${width}px` } as CSSProperties}
    >
      <Ghost box label="" />
    </span>
  )
}

/** Keeps how tall this stands, for the next visit to hold. */
function useKeepHeight(of: HeldPart) {
  return useCallback(
    (part: HTMLElement | null) => {
      if (!part) return
      const watching = new ResizeObserver(() => {
        const { height } = part.getBoundingClientRect()
        if (height > 0) keepHeight(of, height)
      })
      watching.observe(part)
      return () => watching.disconnect()
    },
    [of]
  )
}

/**
 * A name that isn't known yet, as tall as it was last time. One never seen here may take more lines
 * than one, so on a phone the tabs under it wait for it (styles.css).
 */
export function GhostName({ of }: { of?: HeldPart }) {
  const delay = useGhostDelay()
  const [height] = useState(() => (of ? heightOf(of) : undefined))
  return (
    <span
      className={of && !height ? 'ghost-name unseen' : 'ghost-name'}
      style={{ ...delay, ...(height ? { '--name-held': `${height}px` } : {}) } as CSSProperties}
    >
      <Ghost label="" />
    </span>
  )
}

/** A name that {@link GhostName} held the room of. */
export function Named({ of, children }: { of: HeldPart; children: ReactNode }) {
  return (
    <span className="named" ref={useKeepHeight(of)}>
      {children}
    </span>
  )
}

/**
 * A side that says what is next. On a phone the tabs and the page are under it, so while it waits
 * it keeps the height it had here last time.
 */
export function SideParts({
  of,
  waiting,
  children
}: {
  of: HeldPart
  waiting: boolean
  children?: ReactNode
}) {
  const watch = useKeepHeight(of)
  return waiting ? (
    <GhostSide of={of} />
  ) : (
    <div className="side-parts" ref={watch}>
      {children}
    </div>
  )
}

function GhostSide({ of }: { of: HeldPart }) {
  const delay = useGhostDelay()
  const [height] = useState(() => heightOf(of))
  return (
    <div
      className="side-parts ghost-side"
      style={{ ...delay, ...(height ? { '--side-held': `${height}px` } : {}) } as CSSProperties}
      aria-busy="true"
    >
      <div className="side-box">
        <Ghost heading lines={2} label="" />
        <Ghost box label="" />
      </div>
    </div>
  )
}
