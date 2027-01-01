import { Button } from '@kithtown/ui/react/button'
import { useNoDate } from '../inbox.ts'
import { type EntryProps, refused } from './InboxEntry.tsx'
import { SendButton } from './SendButton.tsx'

/** Players have joined, and the next move is the GM's. Said once. */
export function NoDateYet({ item, shell, onDone }: EntryProps<'find-date'>) {
  const no = useNoDate()
  const id = item.table?.id ?? ''
  const name = item.table?.name ?? 'your campaign'
  return shell(
    `Find a date for ${name}`,
    <>
      {item.players === 1 ? '1 player has' : `${item.players} players have`} joined, and nothing is
      on the calendar. Offer some days, and they’ll say which ones work.
    </>,
    <>
      <Button
        slot="actions"
        variant="primary"
        href={`/campaigns/${encodeURIComponent(id)}#find-a-date`}
      >
        Find a date
      </Button>
      <SendButton
        slot="actions"
        label={`Not now: find a date for ${name}`}
        sending={no.isPending}
        onClick={() => {
          onDone(null)
          no.mutate(id, {
            onSuccess: () =>
              onDone(`You can still find a date from the Session 0 checklist of ${name}.`),
            onError: error => onDone(refused(error))
          })
        }}
      >
        Not now
      </SendButton>
    </>
  )
}
