import { useId } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@kithtown/ui/react/button'
import { Dialog } from '@kithtown/ui/react/dialog'
import { ASK_MESSAGE_MAX } from '../../../src/campaigns/ask-message.ts'

/** What goes with asking to join: a message to whoever answers, or nothing. */
export function AskToJoin({
  open,
  name,
  gm,
  send,
  message,
  onMessage,
  onClose,
  onSend
}: {
  open: boolean
  /** The campaign's. */
  name: string
  gm: string
  /** What the button that sends it says. */
  send: string
  message: string
  onMessage: (message: string) => void
  onClose: () => void
  onSend: () => void
}) {
  const field = useId()
  // Out of the dark header its button is in, so it is drawn as the page's other windows are.
  return createPortal(
    <Dialog open={open} heading={`Ask to join ${name}`} onStClose={onClose}>
      <div className="field">
        <label htmlFor={field}>Message to {gm} (optional)</label>
        <textarea
          id={field}
          rows={3}
          maxLength={ASK_MESSAGE_MAX}
          value={message}
          onChange={e => onMessage(e.target.value)}
        />
      </div>
      <Button slot="actions" onClick={onClose}>
        Cancel
      </Button>
      <Button slot="actions" variant="primary" onClick={onSend}>
        {send}
      </Button>
    </Dialog>,
    document.body
  )
}
