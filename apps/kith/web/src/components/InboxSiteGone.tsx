import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Confirm } from '@kithtown/ui/react/confirm'
import { api } from '../api.ts'
import { type EntryProps, refused } from './InboxEntry.tsx'
import { SendButton } from './SendButton.tsx'

/** Its campaign was deleted on the game site it was made on: its GM concludes it here, or keeps it. */
export function SiteGone({ item, shell, onDone }: EntryProps<'site-gone'>) {
  const client = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const name = item.table?.name ?? 'This campaign'
  const answer = useMutation({
    mutationFn: (choice: 'conclude' | 'keep') =>
      api(`/api/v1/campaigns/${encodeURIComponent(item.table?.id ?? '')}/site-gone`, {
        method: 'POST',
        body: { answer: choice }
      }),
    onSuccess: (_, choice) =>
      onDone(choice === 'conclude' ? `${name} is concluded.` : `${name} stays on Kith.town.`),
    onError: error => onDone(refused(error)),
    onSettled: () => client.invalidateQueries()
  })
  return shell(
    `${name} was deleted on ${item.site}`,
    <>
      It is still a campaign on Kith.town. Conclude it, which keeps its record, or keep it going
      here, which takes its {item.site} characters off its seats.
    </>,
    <>
      <SendButton
        slot="actions"
        variant="primary"
        sending={answer.isPending}
        onClick={() => setConfirming(true)}
      >
        Conclude it
      </SendButton>
      <SendButton slot="actions" sending={answer.isPending} onClick={() => answer.mutate('keep')}>
        Keep it
      </SendButton>
    </>,
    <Confirm
      open={confirming}
      heading={`Conclude ${name}?`}
      message="It ends for good and keeps its record. A concluded campaign can’t be started again."
      confirmLabel="Conclude it"
      cancelLabel="Not now"
      danger
      onStConfirm={() => {
        setConfirming(false)
        answer.mutate('conclude')
      }}
      onStCancel={() => setConfirming(false)}
    />
  )
}
