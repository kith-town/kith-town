import { useNewsRead } from '../inbox.ts'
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
