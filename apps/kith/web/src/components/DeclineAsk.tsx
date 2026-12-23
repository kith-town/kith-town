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
      message="They’re told, and can’t ask to join this campaign again. Your invite link still lets them in if you change your mind."
      confirmLabel="Not this time"
      cancelLabel="Keep them waiting"
      onStConfirm={() => {
        onClose()
        onDecline()
      }}
      onStCancel={onClose}
    />
  )
}
