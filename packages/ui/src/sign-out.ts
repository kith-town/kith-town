// signOutHere(): signing out of a site that keeps some of the player's work in
// the browser, the same way on every site. What is still on its way is sent
// first; if anything is left that the account does not have, the player is
// asked (an <st-confirm> naming it) and can stay signed in; then the session
// ends, and only once it has is this browser's copy removed, so a sign-out the
// server refused loses nothing.
//
//   const answer = await signOutHere({
//     kept: [{ unsaved: () => ['Rook'], send: flush, clear: forgetSheets }],
//     end: signal => fetch('/auth/sign-out/', { method: 'POST', signal }).then(refuseUnlessOk)
//   })
//
// It is for a signed-in player pressing Sign out. Work made without an account,
// and a session that lapsed by itself, never come through here.
import { confirmDialog } from './confirm'
import { deepActive } from './internal/modal'

/** One kind of thing a site keeps in the browser for the signed-in player. */
export interface KeptHere {
  /** What the account does not have yet, each named for the player ("Rook"). Empty when all is saved. */
  readonly unsaved: () => readonly string[] | Promise<readonly string[]>
  /**
   * Sends what is waiting. Called only when something is unsaved; a failure
   * leaves it unsaved. One still running after `clear` must write nothing here:
   * a late answer would put the player's work back.
   */
  readonly send?: () => Promise<unknown>
  /** Removes this browser's copy. Called once the session has ended. */
  readonly clear: () => void | Promise<void>
}

export interface SignOutHereOptions {
  readonly kept: readonly KeptHere[]
  /**
   * Ends the session; throws when the server could not. Pass `signal` to the
   * request: the page takes no input while this runs, so it is given up after `endWithinMs`.
   */
  readonly end: (signal: AbortSignal) => Promise<unknown>
  /** How long the sends get before the player is asked. Defaults to 5000. */
  readonly sendWithinMs?: number
  /** How long the session's end, and each look at and removal of what is kept, gets. Defaults to 15000. */
  readonly endWithinMs?: number
  /** Ask in the site's own dialog instead: true signs out and loses what is named. */
  readonly ask?: (unsaved: readonly string[]) => Promise<boolean>
}

/** `stayed`: the player chose to stay signed in, and nothing changed. */
export type SignOutHereAnswer = 'signed-out' | 'stayed'

const NAMED = 3

/** The warning's body, naming the first few things that would be lost. */
export function unsavedMessage(unsaved: readonly string[]): string {
  const more = unsaved.length - NAMED
  const names = [...unsaved.slice(0, NAMED), ...(more > 0 ? [`${more} more`] : [])]
  const last = names.pop() ?? ''
  const list = names.length === 0 ? last : `${names.join(', ')} and ${last}`
  return `Not saved to your account yet: ${list}. Signing out removes your work from this browser, so these changes would be lost.`
}

const askToLose = (unsaved: readonly string[]): Promise<boolean> =>
  confirmDialog({
    heading: 'Sign out without saving?',
    message: unsavedMessage(unsaved),
    confirmLabel: 'Sign out anyway',
    cancelLabel: 'Stay signed in',
    danger: true
  })

const unsavedIn = async (kept: readonly KeptHere[]): Promise<string[]> =>
  (await Promise.all(kept.map(each => each.unsaved()))).flat()

async function sendAll(kept: readonly KeptHere[], withinMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<void>(resolve => {
    timer = setTimeout(resolve, withinMs)
  })
  // A send that fails is seen in what is still unsaved.
  await Promise.race([Promise.allSettled(kept.map(async each => each.send?.())), late])
  clearTimeout(timer)
}

/**
 * Puts focus back on `element`; a row of an account menu that has closed since
 * cannot take it, so the menu's own button does.
 */
function refocus(element: Element | null, menu: Element | null): void {
  if (element instanceof HTMLElement && element.isConnected) element.focus()
  if (deepActive() === element || menu === null) return
  const button =
    menu.querySelector<HTMLElement>(
      '[slot="trigger"]:is(button, [role="button"]), [slot="trigger"] :is(button, [role="button"])'
    ) ?? menu.shadowRoot?.querySelector<HTMLElement>('.control')
  button?.focus()
}

/**
 * Runs `task` with the page taking no input, so nothing is edited between the
 * last look at what is unsaved and its removal. Focus comes back if it was lost.
 */
async function withPageHeld<T>(task: () => Promise<T>): Promise<T> {
  const { body } = document
  const focused = deepActive()
  const menu = document.activeElement?.closest('st-account-menu') ?? null
  const was = body.inert
  body.inert = true
  try {
    return await task()
  } finally {
    body.inert = was
    refocus(focused, menu)
  }
}

/** `task`'s answer, or a refusal once its time is out: a held page is always let go. */
async function within<T>(ms: number, task: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const giveUp = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const reason = new Error('signing out took too long')
      giveUp.abort(reason)
      reject(reason)
    }, ms)
  })
  try {
    return await Promise.race([task(giveUp.signal), late])
  } finally {
    clearTimeout(timer)
  }
}

/** Whether `unsaved` has anything `agreed` does not; two things of one name are two. */
function anyNew(unsaved: readonly string[], agreed: readonly string[]): boolean {
  const left = [...agreed]
  return unsaved.some(name => {
    const at = left.indexOf(name)
    if (at === -1) return true
    left.splice(at, 1)
    return false
  })
}

/** Every copy gets its turn, even after one that failed. */
async function clearAll(kept: readonly KeptHere[]): Promise<void> {
  const cleared = await Promise.allSettled(kept.map(async each => each.clear()))
  const failed = cleared.find(each => each.status === 'rejected')
  if (failed !== undefined) throw failed.reason
}

async function run(options: SignOutHereOptions): Promise<SignOutHereAnswer> {
  const { kept, end, sendWithinMs = 5000, endWithinMs = 15_000, ask = askToLose } = options
  /** What the player said may be lost. */
  let agreed: readonly string[] = []
  let sent = false
  for (;;) {
    // The look and the removal are one step: anything not agreed to stops it.
    const left = await withPageHeld(async () => {
      const unsaved = await within(endWithinMs, () => unsavedIn(kept))
      if (anyNew(unsaved, agreed)) return unsaved
      await within(endWithinMs, end)
      await within(endWithinMs, () => clearAll(kept))
      return undefined
    })
    if (left === undefined) return 'signed-out'
    if (!sent) {
      sent = true
      await sendAll(kept, sendWithinMs)
      continue
    }
    if (!(await ask(left))) return 'stayed'
    agreed = left
  }
}

let running: Promise<SignOutHereAnswer> | undefined

/**
 * Signs out, removing what this browser kept for the player. Rejects when the
 * session could not be ended (nothing was removed) or a copy could not be
 * removed. A second press while one is under way gets the first one's answer.
 */
export function signOutHere(options: SignOutHereOptions): Promise<SignOutHereAnswer> {
  running ??= run(options).finally(() => {
    running = undefined
  })
  return running
}
