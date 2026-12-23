import { clearDrafts } from './drafts.ts'
import { keepAccountWidth } from './was-signed-in.ts'

/** Signs out at `path`, then opens the front page. Unsaved writing goes only once it has worked. */
export async function signOut(path: string): Promise<void> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}'
  }).catch(() => undefined)
  if (!response?.ok)
    throw new Error('Kith.town couldn’t sign you out. Give it a sec and try again.')
  clearDrafts()
  keepAccountWidth(null)
  window.location.assign('/')
}
