/** What a page and a site's Worker say to each other about saved lists (`list.ts`, `d1.ts`). */

/**
 * The account a request is for, as the page knows it. A tab left open while somebody else signed
 * in asks with its old one and is answered 409, so no player's work lands in another's account.
 */
export const FOR_ACCOUNT = 'x-saved-for'

/** What a save is answered with besides 200: the body of each says more. */
export const SAVED = {
  /** Another account is signed in. */
  another: 409,
  /** Deleted, on this device or another. */
  gone: 410,
  /** Made on an older copy: the newer one is in the answer. */
  conflict: 412,
  tooLarge: 413,
  /** The site won't take it yet; it is tried again. */
  notYet: 403
} as const
