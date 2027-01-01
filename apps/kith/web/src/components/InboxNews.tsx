import { Button } from '@kithtown/ui/react/button'
import { onDay } from '../format.ts'
import { useNewsRead, useRecapRead } from '../inbox.ts'
import { type EntryProps, refused } from './InboxEntry.tsx'
import { NewsWords, newsTitle } from './NewsWords.tsx'
import { SendButton } from './SendButton.tsx'

export function News({ item, shell, onDone }: EntryProps<'news'>) {
  const read = useNewsRead()
  const { session } = item
  return shell(
    newsTitle(item),
    <NewsWords item={item} />,
    <SendButton
      slot="actions"
      label={`Got it: ${newsTitle(item)}`}
      sending={read.isPending}
      onClick={() => {
        onDone(null)
        read.mutate(
          { sessionId: session.id, newsId: item.newsId },
          { onError: error => onDone(refused(error)) }
        )
      }}
    >
      Got it
    </SendButton>
  )
}

/** A GM wrote up a session they played in: read on the campaign's page. */
export function NewRecap({ item, shell, onDone }: EntryProps<'new-recap'>) {
  const read = useRecapRead()
  const { session, table, recapId } = item
  const title = `There’s a recap of ${session.title}`
  return shell(
    title,
    <>Your GM wrote it up {onDay(item.at)}.</>,
    <>
      <Button
        slot="actions"
        variant="primary"
        href={`/campaigns/${encodeURIComponent(table?.id ?? '')}/sessions#past-${session.id}`}
        onClick={() => read.mutate(recapId)}
      >
        Read it
      </Button>
      <SendButton
        slot="actions"
        label={`Got it: ${title}`}
        sending={read.isPending}
        onClick={() => {
          onDone(null)
          read.mutate(recapId, { onError: error => onDone(refused(error)) })
        }}
      >
        Got it
      </SendButton>
    </>
  )
}
