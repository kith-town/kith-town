import { Confirm } from '@kithtown/ui/react/confirm'

/** Asked once before somebody is told not this time, since they can't ask again. */
export function DeclineAsk({
  name,
  onClose,
  onDecline
}: {
  /** Whose ask it is; null keeps it shut. */
  name: string | null
  onClose: () => void
  onDecline: () => void
}) {
  return (
    <Confirm
      open={name !== null}
      heading={name ? `Say not this time to ${name}?` : ''}
      message="They get told, and can’t ask again. Your invite link still works for them."
      confirmLabel="Not this time"
      cancelLabel="Cancel"
      onStConfirm={() => {
        onClose()
        onDecline()
      }}
      onStCancel={onClose}
    />
  )
}
