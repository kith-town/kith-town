import { clearDrafts } from './drafts.ts'
import { addressHere, endHere } from './notices.ts'
import { keepAccountWidth } from './was-signed-in.ts'

/** A browser's push service can hang, which mustn't keep anybody signed in. */
const soon = <T>(answer: Promise<T>): Promise<T | undefined> =>
  Promise.race([answer, new Promise<undefined>(done => setTimeout(done, 2_000))])

/** Signs out at `path`, then opens the front page. Unsaved writing goes only once it has worked. */
export async function signOut(path: string): Promise<void> {
  const device = await soon(addressHere())
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(device == null ? {} : { device })
  }).catch(() => undefined)
  if (!response?.ok)
    throw new Error('Kith.town couldn’t sign you out. Give it a sec and try again.')
  // The next person here mustn't get their notifications.
  await soon(endHere())
  // Last: the page can be written on until it goes.
  clearDrafts()
  keepAccountWidth(null)
  window.location.assign('/')
}
