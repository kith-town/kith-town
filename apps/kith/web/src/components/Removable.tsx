import { useEffect, useRef, type ReactNode } from 'react'
import { focusWords } from '@kithtown/ui/focus'
import { Button } from '@kithtown/ui/react/button'
import { useRemoval } from '../said.ts'

/**
 * A row's words and its Remove button. Pressed, the row says "Removed." with an Undo in its place
 * for a few seconds, and only then is it taken away.
 */
export function Removable({
  name,
  remove,
  children
}: {
  name: string
  remove: () => Promise<unknown>
  children: ReactNode
}) {
  const { state, start, undo } = useRemoval(remove)
  const button = useRef<HTMLElement>(null)
  const undoButton = useRef<HTMLElement>(null)
  const words = useRef<HTMLSpanElement>(null)
  const was = useRef(state)
  // Each button takes the other's place, and the keyboard goes with it. Once the time to undo is up
  // it goes on to the next row, but only from here: by then they may be writing elsewhere.
  useEffect(() => {
    const before = was.current
    was.current = state
    if (before === state) return
    if (state === 'going') return undoButton.current?.focus()
    if (document.activeElement && document.activeElement !== document.body) return
    if (state === 'here') return button.current?.focus()
    const row = words.current?.parentElement
    const beside = [row?.nextElementSibling, row?.previousElementSibling]
      .map(one => one?.querySelector<HTMLElement>('st-button'))
      .find(Boolean)
    if (beside) beside.focus()
    else focusWords(row?.closest('section')?.querySelector<HTMLElement>('h2') ?? null)
  }, [state])
  return (
    <>
      {state === 'here' ? children : null}
      <span ref={words} role="status" className={state === 'here' ? 'visually-hidden' : 'removed'}>
        {state === 'here' ? '' : 'Removed.'}
      </span>
      {state === 'here' ? (
        <Button ref={button} size="sm" label={`Remove ${name}`} onClick={start}>
          Remove
        </Button>
      ) : state === 'going' ? (
        <Button ref={undoButton} size="sm" label={`Undo: put back ${name}`} onClick={undo}>
          Undo
        </Button>
      ) : null}
    </>
  )
}
