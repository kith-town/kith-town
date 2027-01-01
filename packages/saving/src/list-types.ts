/** What a site gives `createSavedList`, and what it gets. */
import type { Ask, QueueOptions } from './queue'

/** One saved thing. `updatedAt` names the copy: the account gives each save a later one. */
export interface SavedItem {
  id: string
  updatedAt: number
}

/** What a store tells its list: an item saved or deleted on this device. */
export type LocalChange<T> =
  | {
      readonly kind: 'save'
      readonly item: T
      /** The item before this change, unless it is new. */
      readonly was?: T | undefined
      /** The screen or robot that made it, for the log. Default `page`. */
      readonly source?: string | undefined
    }
  /** `hold`: the account is told at `letGo`, and until then it can be taken back (`takeBack`). */
  | { readonly kind: 'delete'; readonly id: string; readonly hold?: boolean | undefined }

/** Where what is on this device stands with the account. */
export type SavedStatus =
  /** Signed out: this browser only. */
  | 'local'
  | 'syncing'
  | 'saved'
  /** Signed in, but a send did not arrive; it is tried again with a growing pause. */
  | 'failed'
  /** Something here is larger than the account takes, so it stays in this browser alone. */
  | 'tooLarge'
  /** The site won't take something yet, for a reason of its own; tried again like `failed`. */
  | 'notYet'
  /** The site won't take a save or a delete, and said why (`why`). A refresh tries a save again. */
  | 'refused'

/** Who is signed in, as the site's page knows it. */
export interface Session {
  /** The account's id, or null when nobody is, or it is not known yet. */
  readonly account: () => string | null
  readonly subscribe: (listener: () => void) => () => void
  /** Asks the Worker again; false when it did not say. */
  readonly refresh: () => Promise<boolean>
}

export interface SavedListOptions<T extends SavedItem> {
  /** The list's address, with its trailing slash; an item is at `<api><id>/`. */
  readonly api: string
  /** The list's name in the account's answer. */
  readonly listName: string
  readonly session: Session
  /**
   * The localStorage key for ids deleted on this device that the account has not been told of.
   * Never rename one, or the next: players' unsent work lives under them.
   */
  readonly deletedKey: string
  /** The localStorage key for whose copy this is, and what of it the account has. */
  readonly holdingKey: string
  /** Two edits of one item, both from `base`, as one; `later` wins what both changed. */
  readonly mergeItem?: ((base: T, later: T, earlier: T) => T) | undefined
  /**
   * Which values that two devices changed are the player's to settle (`QueueOptions.asks`); for the
   * others the later edit wins. The page shows the questions: `subscribe`, `asks()`, `answer()`.
   */
  readonly asks: NonNullable<QueueOptions['asks']>
  readonly isAuto?: QueueOptions['isAuto']
  /** What the player calls one, for the sign-out warning. */
  readonly nameOf: (item: T) => string
  /** Work still being prepared on this page; signing out waits for it before it sends. */
  readonly settle?: (() => Promise<unknown>) | undefined
  /** Work on an item kept outside its record that the account does not have. */
  readonly unsavedBeside?: ((item: T) => boolean) | undefined
  /** Removes what is kept beside an item's record (artwork, rolls). */
  readonly forget?: ((id: string) => void) | undefined
  /** The store's list as it is now. */
  readonly all: () => T[]
  /** Changes one item as the player would: the store tells `onLocalChange` of it. */
  readonly update: (id: string, change: (item: T) => T) => void
  /** An item as the account sent it, with the fields an older save lacks filled in. */
  readonly upgrade: (item: T) => T
  /** Writes a settled list to the store, without it coming back as a local change. */
  readonly replace: (list: T[]) => void
  readonly onLocalChange: (listener: (change: LocalChange<T>) => void) => () => void
  /** Runs once a refresh has settled and its sends have arrived. */
  readonly afterPull?: (() => Promise<void>) | undefined
}

export interface SavedList {
  /** Hears each change of status or of `asks`. The first call starts the list. */
  readonly subscribe: (listener: () => void) => () => void
  readonly status: () => SavedStatus
  /** While the status is `refused`: the site's words for it. */
  readonly why: () => string | null
  /** Reads the account's list again, unless an edit here is still on its way. */
  readonly refresh: () => void
  /** Whether the account has this device's copy of an item as it is now. */
  readonly isSaved: (id: string) => boolean
  /** Whether deleting an item here deletes it from an account too, now or at its next sign-in. */
  readonly goesFromAccount: (id: string) => boolean
  /** Before a deleted item is put back: whether the account, which never takes a deleted id again, was not told. */
  readonly takeBack: (id: string) => boolean
  readonly letGo: (id: string) => void
  /** The account has given an item away: this device's copy goes too, with nothing to tell the account. */
  readonly gaveAway: (id: string) => void
  /** What the player has to settle: values two devices changed, each to something else. */
  readonly asks: () => readonly Ask[]
  /** The player's answer: this device's value, or the one the account has. */
  readonly answer: (ask: Ask, keep: 'mine' | 'theirs') => void
  /** This list, for the kit's `signOutHere`. */
  readonly kept: {
    readonly unsaved: () => string[]
    readonly send: () => Promise<void>
    readonly clear: () => void
  }
  /** Drops a copy another account left here, now that this one is signed in. */
  readonly dropAnothers: () => Promise<void>
}
