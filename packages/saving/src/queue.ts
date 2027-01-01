/**
 * The edits a page has made and the keeper has not answered yet: kept on the device, so a dead
 * line or a reload loses none, and sent in the order they were made.
 *
 *   - A unit holds at most one edit that was never sent: a later one folds into it. One already
 *     sent may have landed, so a later edit waits behind it as an op of its own.
 *   - An edit refused because another screen's landed first is merged with the newer copy and sent
 *     again. What both changed, each to something else, is the player's to settle (`asks`).
 *   - One the keeper will not take as it is stays here with why, and is not sent again until the
 *     player changes or answers it.
 *
 * It knows no transport and no storage: `createSavedList` gives it HTTP and localStorage, a site
 * with a socket its own.
 */
import { type Clash, clashesOf, merge3, valueAt, withValueAt } from './merge'
import {
  type Body,
  diffBodies,
  fieldsOf,
  foldOps,
  isBookkeeping,
  isEmptyOp,
  type OpInput,
  patched,
  sameValue
} from './op'

/** One edit that waits. */
export interface Waiting {
  readonly op: OpInput
  /** What the unit held before it: the whole body where the page has it, else the op's fields. */
  readonly was: Body
  /** When it joined: the order they go in. */
  readonly made: number
  /** When each field was last changed, where edits made at different times became this one. */
  readonly times?: Readonly<Record<string, number>> | undefined
  /** It has gone out at least once, and may have landed. */
  readonly sent?: true | undefined
  /** Why the keeper would not take it. */
  readonly refused?: string | undefined
}

/** Where the waiting edits are kept. Read afresh each time, as a browser's tabs share one place. */
export interface QueueStore {
  /** Every waiting edit, oldest first. */
  readonly read: () => readonly Waiting[]
  /** Replaces a unit's waiting edits. */
  readonly write: (unitId: string, next: readonly Waiting[]) => void
}

/** The keeper's copy of a unit. */
export interface Kept {
  readonly id: string
  readonly seq: number
  readonly body: Body
}

/** What the keeper said of one edit; a throw is no answer, and the edit goes again. */
export type Answer =
  /** It is in, now or from an earlier send; `unit` as it stands. */
  | { readonly is: 'applied'; readonly unit: Kept }
  /** Made on an older copy; `unit` is the newer one. */
  | { readonly is: 'conflict'; readonly unit: Kept }
  /** The unit was deleted elsewhere. */
  | { readonly is: 'gone' }
  /** Not as it is: `why` in the site's words or a code of its own. */
  | { readonly is: 'refused'; readonly why: string }

export type Send = (op: OpInput) => Promise<Answer>

/** One value two screens changed, for the player to settle: the keeper has `theirs`. */
export interface Ask extends Clash {
  readonly unitId: string
  /** Names this question, so an answer given in another tab settles it here. */
  readonly id: string
}

export interface QueueOptions {
  readonly store: QueueStore
  readonly send: Send
  /** The keeper's copy of a unit, with what still waits here on top; `null`: it is gone. */
  readonly settled: (unitId: string, kept: Kept | null, shown: Body | null) => void
  /** Two edits of one unit as one; `later` wins what both changed. Default `merge3`. */
  readonly merge?: ((base: Body, later: Body, earlier: Body) => Body) | undefined
  /**
   * Which values that both changed are the player's to settle; for the others the later edit wins
   * (a list with no names in it, a field the site works out itself). Default: all of them.
   */
  readonly asks?: ((clash: Clash, unitId: string) => boolean) | undefined
  /** The player has something to settle. */
  readonly ask?: ((asks: readonly Ask[]) => void) | undefined
  /** Edits the site made by itself from this source are worked out again, never asked about. */
  readonly isAuto?: ((source: string) => boolean) | undefined
  readonly newId?: (() => string) | undefined
}

export interface Queue {
  /** Keeps an edit, folded into the unit's last where that was never sent. */
  add(op: OpInput, was: Body): void
  /** A unit's waiting edits, oldest first; every unit's without an id. */
  waiting(unitId?: string): readonly Waiting[]
  /**
   * Sends what a unit has waiting until none is left that can go. Rejects when the keeper did not
   * answer. One run at a time for a unit: a call while one is under way runs after it.
   */
  flush(unitId: string): Promise<void>
  /** Whether a unit's edits are on their way right now. */
  isSending(unitId?: string): boolean
  /** A refused edit may be taken now: it goes with the next `flush`. */
  retry(unitId: string): void
  /** The unit is gone from here, and what waited for it. */
  forget(unitId: string): void
}

/** How often one edit is merged and sent again while another screen keeps saving. */
const MAX_MERGES = 4

export function createQueue(options: QueueOptions): Queue {
  const { store, send, settled, merge = merge3, isAuto = () => false } = options
  const { newId = () => crypto.randomUUID() } = options

  const waiting = (unitId?: string) => {
    const all = store.read()
    return unitId === undefined ? all : all.filter(w => w.op.unitId === unitId)
  }

  /** What the page shows of a unit: the keeper's copy, and each waiting edit on top. */
  const shownOn = (body: Body, rest: readonly Waiting[]) =>
    rest.reduce((shown, w) => patched(shown, w.op), body)

  /**
   * An edit as one made on `kept`; null where that copy has it all already. The player is asked
   * of what both changed, and until then the keeper's value stands.
   */
  function onto(w: Waiting, kept: Kept, asks: Ask[]): Waiting | null {
    if (w.op.baseSeq === null && !('id' in w.was)) return whole(w, kept)
    const mine = patched(w.was, w.op)
    const theirs = onlyFields(kept.body, w)
    let both = inOrder(w, mine, theirs, stampOf(kept))
    if (!isAuto(w.op.source))
      for (const clash of clashesOf(w.was, mine, theirs)) {
        if (options.ask === undefined || options.asks?.(clash, w.op.unitId) === false) continue
        const ask = { ...clash, unitId: w.op.unitId, id: `${w.op.id}:${clash.path.join('.')}` }
        // The site's own rule settled it some third way.
        const now = valueAt(both, clash.path)
        if (!sameValue(now, clash.mine) && !sameValue(now, clash.theirs)) continue
        both = withValueAt(both, clash.path, clash.theirs)
        // Two edits of one value behind each other: the player's last is the one to offer.
        const same = asks.findIndex(each => sameValue(each.path, ask.path))
        asks.splice(same < 0 ? asks.length : same, 1, ask)
      }
    const { patch, unset } = diffBodies(theirs, both)
    const { unset: _, ...op } = w.op
    const next: OpInput = {
      ...op,
      id: newId(),
      baseSeq: kept.seq,
      patch: { ...patch, ...('updatedAt' in w.op.patch ? { updatedAt: w.op.at } : {}) },
      ...(unset.length === 0 ? {} : { unset })
    }
    if (isEmptyOp(next)) return null
    return { op: next, was: kept.body, made: w.made, ...(w.times ? { times: w.times } : {}) }
  }

  /**
   * An edit and the keeper's copy as one, the later of the two winning. The keeper stamps a copy
   * when it takes it. What of the edit is older than that goes under the copy, and the rest over it.
   */
  function inOrder(w: Waiting, mine: Body, theirs: Body, stamp: number): Body {
    const isNew = (field: string) => timeOf(w, field) >= stamp
    const fields = fieldsOf(w.op).filter(field => !isBookkeeping(field))
    if (fields.every(isNew)) return merge(w.was, mine, theirs)
    if (!fields.some(isNew)) return merge(w.was, theirs, mine)
    const older = { ...mine }
    for (const field of fields.filter(isNew))
      if (Object.hasOwn(w.was, field)) older[field] = w.was[field]
      else Reflect.deleteProperty(older, field)
    return merge(older, mine, merge(w.was, theirs, older))
  }

  /** A whole unit whose start is not known, met by a copy the keeper has: the newer one stands. */
  function whole(w: Waiting, kept: Kept): Waiting | null {
    if (w.op.at <= stampOf(kept)) return null
    const { patch } = diffBodies(kept.body, patched({}, w.op))
    const op = { ...w.op, id: newId(), baseSeq: kept.seq, patch }
    return isEmptyOp(op) ? null : { op, was: kept.body, made: w.made }
  }

  /** Every edit behind one that was answered, made on the copy it left. */
  function follow(rest: readonly Waiting[], kept: Kept, asks: Ask[]): Waiting[] {
    let { body } = kept
    const out: Waiting[] = []
    for (const w of rest) {
      // Gone out already, it keeps its id: the keeper knows whether it landed.
      const next = w.sent ? w : onto(w, { ...kept, body }, asks)
      if (next === null) continue
      out.push(next)
      body = patched(body, next.op)
    }
    return out
  }

  async function run(unitId: string): Promise<void> {
    for (let merges = 0; ; ) {
      const first = waiting(unitId)[0]
      if (first === undefined || first.refused !== undefined) return
      const going: Waiting = { ...first, sent: true }
      store.write(unitId, [going, ...waiting(unitId).slice(1)])
      const answer = await send(going.op)
      const now = waiting(unitId)
      // Signed out, deleted here, or answered in another tab meanwhile.
      if (now[0]?.op.id !== going.op.id) {
        if (now.length === 0) return
        continue
      }
      const rest = now.slice(1)
      if (answer.is === 'refused') {
        // It did not land, so what follows may fold into it: shorter, it may yet go.
        const held = unsent(going)
        if (rest.length === 0) {
          store.write(unitId, [{ ...held, refused: answer.why }])
          return
        }
        store.write(unitId, [rest.reduce(folded, held)])
        continue
      }
      if (answer.is === 'gone') {
        store.write(unitId, [])
        settled(unitId, null, null)
        return
      }
      const { unit } = answer
      const asks: Ask[] = []
      const left = follow(answer.is === 'applied' ? rest : [unsent(now[0]), ...rest], unit, asks)
      store.write(unitId, left)
      settled(unitId, unit, shownOn(unit.body, left))
      if (asks.length > 0) options.ask?.(asks)
      if (answer.is === 'conflict' && ++merges > MAX_MERGES)
        throw new Error('another screen keeps saving')
    }
  }

  const sending = new Map<string, Promise<void>>()
  function flush(unitId: string): Promise<void> {
    const before = sending.get(unitId) ?? Promise.resolve()
    const mine = before.catch(() => {}).then(() => run(unitId))
    sending.set(unitId, mine)
    const done = () => {
      if (sending.get(unitId) === mine) sending.delete(unitId)
    }
    mine.then(done, done)
    return mine
  }

  const isOwn = ({ op }: Pick<Waiting, 'op'>) => isAuto(op.source)
  /** `b` after `a` as one edit, `b`'s, unless only `a` was the player's: theirs are asked about. */
  function folded(a: Waiting, b: Pick<Waiting, 'op' | 'times'>): Waiting {
    const { refused: _, ...rest } = a
    const op = foldOps(a.op, b.op)
    const times: Record<string, number> = {}
    for (const field of fieldsOf(op))
      times[field] = fieldsOf(b.op).includes(field) ? timeOf(b, field) : timeOf(a, field)
    return { ...rest, op: isOwn(b) ? { ...op, source: a.op.source } : op, times }
  }

  return {
    waiting,
    flush,
    isSending: unitId => (unitId === undefined ? sending.size > 0 : sending.has(unitId)),
    retry(unitId) {
      const [first, ...rest] = waiting(unitId)
      if (first?.refused === undefined) return
      const { refused: _, ...again } = first
      store.write(unitId, [again, ...rest])
    },
    forget: unitId => store.write(unitId, []),
    add(op, was) {
      const own = waiting(op.unitId)
      const last = own.at(-1)
      // The player's edit and the site's own stay apart, as only the first is theirs to undo; but
      // one that was refused goes nowhere until what follows is in it.
      if (last && !last.sent && (last.refused !== undefined || isOwn(last) === isOwn({ op }))) {
        store.write(op.unitId, [...own.slice(0, -1), folded(last, { op })])
        return
      }
      const made = Math.max(Date.now(), (last?.made ?? 0) + 1)
      store.write(op.unitId, [...own, { op, was, made }])
    }
  }
}

const unsent = ({ sent: _, ...w }: Waiting): Waiting => w
const timeOf = ({ op, times }: Pick<Waiting, 'op' | 'times'>, field: string) =>
  times?.[field] ?? op.at

/** Of a whole body all of it; where the edit knew only its own fields, those. */
function onlyFields(body: Body, { was, op }: Waiting): Body {
  if ('id' in was) return body
  const fields = new Set([...Object.keys(was), ...Object.keys(op.patch), ...(op.unset ?? [])])
  return Object.fromEntries(Object.entries(body).filter(([field]) => fields.has(field)))
}

const stampOf = ({ body }: Kept): number =>
  typeof body.updatedAt === 'number' ? body.updatedAt : 0
