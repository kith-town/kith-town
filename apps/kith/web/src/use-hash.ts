import { useLayoutEffect, useRef } from 'react'
import { useRouterState } from '@tanstack/react-router'

/** Goes to the part of the page its address names once it is there: the browser looked before it was. */
export function useHash(shown: boolean) {
  const at = useRouterState({
    select: state => `${state.location.pathname}#${state.location.hash}`
  })
  const gone = useRef('')
  useLayoutEffect(() => {
    if (!shown || gone.current === at) return
    gone.current = at
    const hash = at.slice(at.indexOf('#') + 1)
    if (hash) document.getElementById(hash)?.scrollIntoView()
  }, [shown, at])
}
