import { useState } from 'react'
import { Confirm } from '@kithtown/ui/react/confirm'
import { SendButton } from './SendButton.tsx'

/** A button that gives something back, asked once first where there is a `question` to it. */
export function TakeBack({
  label,
  question,
  sending,
  onSure,
  className,
  size
}: {
  label: string
  question?: string | undefined
  sending: boolean
  onSure: () => void
  className?: string
  size?: 'sm'
}) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <SendButton
        {...(className ? { className } : {})}
        {...(size ? { size } : {})}
        sending={sending}
        onClick={() => (question ? setAsking(true) : onSure())}
      >
        {label}
      </SendButton>
      {question ? (
        <Confirm
          open={asking}
          heading={`${label}?`}
          message={question}
          confirmLabel={label}
          cancelLabel="Cancel"
          onStConfirm={() => {
            setAsking(false)
            onSure()
          }}
          onStCancel={() => setAsking(false)}
        />
      ) : null}
    </>
  )
}
