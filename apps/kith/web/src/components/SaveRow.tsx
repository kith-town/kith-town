import { useEffect, useRef } from 'react'
import { focusWords } from '@kithtown/ui/focus'
import { SaveBar, type SaveState } from '@kithtown/ui/react/save-bar'
import { SendButton } from './SendButton.tsx'
import { SubmitButton } from './SubmitButton.tsx'

/** Labels that name several things. */
const PLURAL: ReadonlySet<string> = new Set(['Seats', 'Sessions planned'])

/** Which fields wait to be saved: "Usual place has changed.", "Name and 2 more have changed." */
export function changedWords(labels: readonly string[]): string {
  const [first = 'Something', second, ...rest] = [...new Set(labels)]
  if (second === undefined) return `${first} ${PLURAL.has(first) ? 'have' : 'has'} changed.`
  return rest.length
    ? `${first} and ${rest.length + 1} more have changed.`
    : `${first} and ${second.charAt(0).toLowerCase()}${second.slice(1)} have changed.`
}

/**
 * A form's Save. Nothing at all until something is unsaved; then a bar that keeps to the foot of the
 * window, naming what changed, and what became of it where the button was. Goes last in its <form>.
 */
export function SaveRow({
  changed,
  saving,
  saved,
  failed = null,
  disabled = false,
  onDiscard
}: {
  /** The labels of the fields that changed. */
  changed: readonly string[]
  saving: boolean
  /** It was just saved. */
  saved: boolean
  /** Why the last save was refused, said beside the button that asked for it. */
  failed?: string | null | undefined
  disabled?: boolean
  onDiscard: () => void
}) {
  const bar = useRef<HTMLElement>(null)
  const open = changed.length > 0 || saving
  const state: SaveState = saving
    ? 'saving'
    : open
      ? failed
        ? 'failed'
        : 'unsaved'
      : saved
        ? 'saved'
        : 'idle'
  // The buttons go once there is nothing to save: the keyboard stays where they were.
  const was = useRef(open)
  useEffect(() => {
    if (was.current && !open && document.activeElement === document.body) focusWords(bar.current)
    was.current = open
  }, [open])
  return (
    <SaveBar
      ref={bar}
      className="save-row"
      state={state}
      message={
        state === 'unsaved'
          ? changedWords(changed)
          : state === 'saved'
            ? 'Saved.'
            : state === 'failed'
              ? (failed ?? undefined)
              : undefined
      }
    >
      {open ? (
        <>
          <SendButton onClick={onDiscard} sending={saving} disabled={disabled}>
            Discard
          </SendButton>
          <SubmitButton variant="primary" sending={saving} disabled={disabled}>
            Save
          </SubmitButton>
        </>
      ) : null}
    </SaveBar>
  )
}
