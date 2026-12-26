import { useId, useRef, useState, type ComponentProps, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { Button } from '@kithtown/ui/react/button'
import { KINDS, WIKI_MARKS, nameKey, sameName, wikiMark } from '../../../src/wiki-words.ts'
import { caretAt } from '@kithtown/ui/caret'
import { kindOne, useWikiEdits, type WikiRow } from '../wiki.ts'
import { Failed } from './Notice.tsx'
import { WikiPicture } from './WikiBits.tsx'
import { useWikiHere } from './WikiLink.tsx'

const MOST = 6
/** A link begun and not closed, up to where the keyboard is. */
const BEGUN = /\[\[([^[\]|\n]{0,80})$/

/** What is left of a link from there: more of its title, then words of its own. */
const REST = /^[^[\]|\n]*(\|[^[\]\n]*)?\]\]/

interface Offer {
  key: string
  page?: WikiRow
  words: string
  note?: string
  take: () => void
}

type Area = Omit<ComponentProps<'textarea'>, 'value' | 'onChange' | 'ref'> & {
  id: string
  value: string
  onText: (text: string) => void
  /** The page being written, which has no need of a link to itself. */
  self?: string | undefined
  /** Only the GM reads these words: a page added from them starts hidden, as its name may tell. */
  secret?: boolean
  /** With the buttons that type bold, a heading and the rest over it. */
  marks?: boolean
}

/**
 * A text area where `[[` offers the wiki's pages, and to add one that isn't there yet. The words
 * keep the keyboard throughout: arrows choose, Enter or Tab takes, Escape puts the list away.
 */
export function LinkingText({
  value,
  onText,
  self,
  secret = false,
  marks = false,
  onKeyDown,
  ...area
}: Area) {
  const wiki = useWikiHere()
  const { add } = useWikiEdits(wiki?.slug ?? '')
  const box = useRef<HTMLTextAreaElement>(null)
  const list = useId()
  const [menu, setMenu] = useState<{ from: number; to: number; x: number; y: number }>()
  const [on, setOn] = useState(0)
  // One being added is waited for, from the press itself: a second can come before the next draw.
  const sent = useRef(false)
  // A page to add, whose kind is asked for next.
  const [adding, setAdding] = useState<string>()
  const close = () => {
    setMenu(undefined)
    setAdding(undefined)
  }

  const look = () => {
    const el = box.current
    if (!el || !wiki || el.readOnly) return
    const { selectionStart: to, selectionEnd } = el
    const begun = to === selectionEnd ? BEGUN.exec(el.value.slice(0, to)) : null
    if (!begun) return close()
    if (menu?.to === to && menu.from === begun.index) return
    const { x, y } = caretAt(el, begun.index)
    // Near the box's far edge it stays inside it.
    setMenu({ from: begun.index, to, x: Math.max(0, Math.min(x, el.offsetWidth - 300)), y })
    setAdding(undefined)
    setOn(0)
  }

  const put = (title: string) => {
    const el = box.current
    if (!el || !menu) return
    // Inside a link already there, that one is changed, and keeps words of its own.
    const rest = value.slice(menu.to)
    const tail = REST.exec(rest)
    const link = `[[${title}${tail?.[1] ?? ''}]]`
    const after = rest.slice(tail?.[0].length ?? 0)
    flushSync(() => {
      onText(value.slice(0, menu.from) + link + after)
      close()
    })
    el.focus()
    el.setSelectionRange(menu.from + link.length, menu.from + link.length)
  }

  /** Types a mark around what is chosen, or takes it off again. */
  const mark = (which: (typeof WIKI_MARKS)[number]['id']) => {
    const el = box.current
    if (!el || el.readOnly) return
    const next = wikiMark(which, { text: value, from: el.selectionStart, to: el.selectionEnd })
    if (area.maxLength !== undefined && next.text.length > area.maxLength) return
    flushSync(() => onText(next.text))
    el.focus()
    el.setSelectionRange(next.from, next.to)
    look()
  }

  const typed = menu
    ? value
        .slice(menu.from + 2, menu.to)
        .trim()
        .replace(/\s+/g, ' ')
    : ''
  const offers = (): Offer[] => {
    if (!wiki || !menu) return []
    if (adding !== undefined)
      // A character's page comes with them, from the party.
      return KINDS.filter(kind => kind.id !== 'character').map(kind => ({
        key: kind.id,
        words: kind.one,
        take: () => {
          sent.current = true
          add.mutate(
            {
              title: adding,
              kind: kind.id,
              summary: '',
              body: '',
              pictureUrl: null,
              ...(secret ? { hidden: true } : {})
            },
            {
              onSuccess: () => put(adding),
              onSettled: () => {
                sent.current = false
              }
            }
          )
        }
      }))
    const key = nameKey(typed)
    const found = wiki.pages
      .filter(page => page.slug !== self && nameKey(page.title).includes(key))
      .sort(
        (a, b) =>
          Number(nameKey(b.title).startsWith(key)) - Number(nameKey(a.title).startsWith(key))
      )
      .slice(0, MOST)
    const rows: Offer[] = found.map(page => ({
      key: page.slug,
      page,
      words: page.title,
      note: page.hidden ? 'Hidden' : kindOne(page.kind),
      take: () => put(page.title)
    }))
    if (typed && !wiki.pages.some(page => sameName(page.title, typed)))
      rows.push({
        key: '+',
        words: `+ New page “${typed}”`,
        ...(secret ? { note: 'Hidden' } : {}),
        take: () => {
          add.reset()
          setAdding(typed)
          setOn(0)
        }
      })
    return rows
  }
  const shown = offers()
  const open = shown.length > 0
  const at = Math.min(on, shown.length - 1)

  const take = (offer: Offer | undefined) => {
    if (!sent.current) offer?.take()
  }
  const press = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(event)
    // Letters still being put together are the keyboard's own.
    if (!open || event.nativeEvent.isComposing) return
    const move = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (move) setOn((at + move + shown.length) % shown.length)
    else if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) {
      take(shown[at])
    } else if (event.key === 'Escape') close()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <>
      {marks ? (
        // biome-ignore lint/a11y/useSemanticElements: a row of buttons for the box under it, not fields of the form
        <div className="row gap-8" role="group" aria-label="Format">
          {WIKI_MARKS.map(({ id, name }) => (
            <Button key={id} size="sm" onClick={() => mark(id)}>
              {name}
            </Button>
          ))}
        </div>
      ) : null}
      <div className="linking">
        <textarea
          {...area}
          ref={box}
          value={value}
          readOnly={area.readOnly || add.isPending}
          onChange={event => {
            onText(event.target.value)
            look()
          }}
          onSelect={look}
          onKeyDown={press}
          onBlur={close}
          aria-autocomplete={wiki ? 'list' : undefined}
          aria-controls={open ? list : undefined}
          aria-activedescendant={open ? `${list}-${at}` : undefined}
        />
        {open && menu ? (
          <div className="linking-menu" style={{ left: menu.x, top: menu.y }}>
            {adding === undefined ? null : <p id={`${list}-ask`}>What is {adding}?</p>}
            <div
              role="listbox"
              id={list}
              {...(adding === undefined
                ? { 'aria-label': 'Pages to link to' }
                : { 'aria-labelledby': `${list}-ask` })}
            >
              {shown.map((offer, i) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the text area has the keyboard, and takes one with Enter
                <div
                  key={offer.key}
                  id={`${list}-${i}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={i === at}
                  // Pressing one leaves the keyboard in the words.
                  onMouseDown={event => event.preventDefault()}
                  onMouseMove={() => setOn(i)}
                  onClick={() => take(offer)}
                >
                  {offer.page ? <WikiPicture page={offer.page} /> : null}
                  <span>{offer.words}</span>
                  {offer.note ? <small>{offer.note}</small> : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <span className="visually-hidden" role="status">
          {open
            ? adding === undefined
              ? `${shown.length} to choose from. ${shown[at]?.words}`
              : `What is ${adding}? ${shown[at]?.words}`
            : ''}
        </span>
        {add.error ? <Failed>{add.error.message}</Failed> : null}
      </div>
    </>
  )
}
