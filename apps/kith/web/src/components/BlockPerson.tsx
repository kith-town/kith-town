import { Confirm } from '@kithtown/ui/react/confirm'
import type { Person } from '../api.ts'
import { useBlock } from '../blocks.ts'
import { listed } from '../format.ts'

/** Asked once before somebody is blocked. `onDone` is told what came of it, in words. */
export function BlockPerson({
  person,
  onClose,
  onDone
}: {
  /** Who; null keeps it shut. */
  person: Pick<Person, 'id' | 'name'> | null
  onClose: () => void
  onDone: (words: string) => void
}) {
  const block = useBlock()
  return (
    <Confirm
      open={person !== null}
      heading={person ? `Block ${person.name}?` : ''}
      message="You won’t see or join each other’s campaigns. They aren’t told. Campaigns you’re both in stay as they are. You can unblock them on your Account."
      confirmLabel="Block"
      cancelLabel="Cancel"
      danger
      onStConfirm={() => {
        onClose()
        if (!person) return
        block.mutate(
          { userId: person.id, on: true },
          {
            onSuccess: ({ blocked }) => {
              const together =
                blocked.find(one => one.person.id === person.id)?.together.map(c => c.name) ?? []
              onDone(
                `${person.name} is blocked.${together.length ? ` You’re still both in ${listed(together)}.` : ''}`
              )
            },
            onError: error => onDone(error.message)
          }
        )
      }}
      onStCancel={onClose}
    />
  )
}
