import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Confirm } from '@kithtown/ui/react/confirm'
import { api } from '../api.ts'
import { type EntryProps, refused } from './InboxEntry.tsx'
import { SendButton } from './SendButton.tsx'

/** Its campaign was deleted on the game site it was made on: its GM concludes it here, or keeps it. */
export function SiteGone({ item, shell, onDone }: EntryProps<'site-gone'>) {
  const client = useQueryClient()
  const [asking, setAsking] = useState<'conclude' | 'keep' | null>(null)
  const decide = (choice: 'conclude' | 'keep') => {
    setAsking(null)
    answer.mutate(choice)
  }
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
    <>It’s still on Kith.town. Conclude it, or keep running it here.</>,
    <>
      <SendButton slot="actions" sending={answer.isPending} onClick={() => setAsking('conclude')}>
        Conclude campaign
      </SendButton>
      <SendButton slot="actions" sending={answer.isPending} onClick={() => setAsking('keep')}>
        Keep campaign
      </SendButton>
    </>,
    <>
      <Confirm
        open={asking === 'conclude'}
        heading={`Conclude ${name}?`}
        message="It ends for good and keeps its record. A concluded campaign can’t be started again."
        confirmLabel="Conclude campaign"
        cancelLabel="Cancel"
        danger
        onStConfirm={() => decide('conclude')}
        onStCancel={() => setAsking(null)}
      />
      <Confirm
        open={asking === 'keep'}
        heading={`Keep ${name}?`}
        message={`Its ${item.site} characters come off their seats.`}
        confirmLabel="Keep campaign"
        cancelLabel="Cancel"
        onStConfirm={() => decide('keep')}
        onStCancel={() => setAsking(null)}
      />
    </>
  )
}
