import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useMutationState, type MutationCache, type MutationKey } from '@tanstack/react-query'

/**
 * A list whose rows are changed one after another: a press on one row never waits for the save of
 * another. Its changes share a `mutationKey` and a `scope`, so each is sent in its turn; the page
 * shows them as made from `useWaiting`, and one Kith.town won't have is back where it was.
 */

/** What is still being saved under a key, first pressed first. */
export const useWaiting = <V>(mutationKey: MutationKey): V[] =>
  useMutationState({
    filters: { mutationKey, status: 'pending' },
    select: mutation => mutation.state.variables as V
  })

/** Asks before the site is left with changes still waiting their turn: they would go with it. */
export function keepUnsent(changes: MutationCache) {
  window.addEventListener('beforeunload', event => {
    if (changes.getAll().some(({ state }) => state.status === 'pending' && state.isPaused))
      event.preventDefault()
  })
}

/** What was refused after its page was left, for whichever page is up to say (`Missed`). */
let missed: readonly string[] = []
const hearing = new Set<() => void>()
const setMissed = (now: readonly string[]) => {
  missed = now
  for (const hear of hearing) hear()
}
const hear = (changed: () => void) => {
  hearing.add(changed)
  return () => {
    hearing.delete(changed)
  }
}
export const useMissed = (): [readonly string[], () => void] => [
  useSyncExternalStore(hear, () => missed),
  () => setMissed([])
]

/** Somebody a change was about. */
interface Who {
  id: string
  name: string
}

/**
 * Sends such changes, each with its own ending: the hook's `mutate` tells of the last press alone.
 * `refused` is what came of those that failed, a line for each person until they are tried again.
 */
export function useInTurn<V, D>(send: (variables: V) => Promise<D>) {
  const [failed, setFailed] = useState<Record<string, string>>({})
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])
  const change = useCallback(
    ({ id, name }: Who, variables: V, done: (answer: D) => void) => {
      setFailed(({ [id]: _, ...others }) => others)
      send(variables).then(
        answer => {
          if (here.current) done(answer)
        },
        (error: Error) => {
          const words = `${name}: ${error.message}`
          if (here.current) setFailed(all => ({ ...all, [id]: words }))
          else setMissed([...new Set([...missed, words])])
        }
      )
    },
    [send]
  )
  return { change, refused: Object.values(failed) }
}
