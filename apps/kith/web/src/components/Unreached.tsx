import type { useMe } from '../api.ts'
import { Header } from './Header.tsx'
import { NobodyHere } from './Stage.tsx'

/** Whether asking who is here has failed and nothing is known yet. True while it is asked again, so the page holds still. */
export function unreached(me: ReturnType<typeof useMe>): boolean {
  return me.data === undefined && me.errorUpdateCount > 0
}

/**
 * What a page shows until Kith knows who is looking: the header over an empty
 * page, so it never opens as a blank window, and, once that has failed, that it is being tried again. `useMe` does the trying,
 * and the page opens at the address it was asked for.
 */
export function Unreached({ me }: { me: ReturnType<typeof useMe> }) {
  if (!unreached(me))
    return (
      <>
        <Header />
        <main className="page" aria-busy="true" />
      </>
    )
  return (
    <>
      <Header />
      <NobodyHere title="Kith.town can’t be reached">
        <p className="muted" role="status">
          Trying again. This page opens by itself once it answers.
        </p>
      </NobodyHere>
    </>
  )
}
