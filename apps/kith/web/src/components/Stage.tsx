import type { ReactNode } from 'react'

/**
 * A page that is one small thing, such as the sign-in form: it sits on a
 * raised panel over the shared-seats lattice, the front page's own ground.
 */
export function Stage({ busy = false, children }: { busy?: boolean; children?: ReactNode }) {
  return (
    <main className="stage seats-ground" aria-busy={busy}>
      {children ? <div className="stage-box">{children}</div> : null}
    </main>
  )
}

/**
 * A page with nothing to show (a wrong address, a fault): what happened and
 * the way on, beside a patch of the lattice with no table lit.
 */
export function NobodyHere({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="page nobody-here">
      <div className="nobody-words">
        <h1>{title}</h1>
        {children}
      </div>
      <div className="unlit-tables" aria-hidden="true" />
    </main>
  )
}
