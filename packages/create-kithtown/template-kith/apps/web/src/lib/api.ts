/** The pages' calls to the site's own Worker. */
import { signInFor } from './kith'

/** Throws an Error in words for the reader. `null` from a 204. */
export async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  }).catch(() => {
    throw new Error('Couldn’t reach the site. Check your connection and try again.')
  })
  if (res.status === 204) return null as T
  const said = (await res.json().catch(() => ({}))) as T & { errorMessage?: string }
  if (!res.ok) throw new Error(said.errorMessage ?? 'Something went wrong. Try again.')
  return said
}

export const wordsOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** The page's element with that `data-` name. */
export function part<T extends HTMLElement = HTMLElement>(name: string): T {
  const found = document.querySelector<T>(`[data-${name}]`)
  if (found === null) throw new Error(`no [data-${name}] on this page`)
  return found
}

/** Whether somebody is signed in. Nobody is: `[data-signed-out]` is shown, with its link in. */
export async function signedIn(): Promise<boolean> {
  const res = await fetch('/auth/session/').catch(() => null)
  if (res?.ok) return true
  if (res?.status === 401) {
    const back = location.pathname + location.search
    part<HTMLAnchorElement>('sign-in').href = signInFor(back, location.hostname)
    part('signed-out').hidden = false
    return false
  }
  throw new Error('{{name}} can’t tell who is signed in right now. Reload in a minute.')
}
