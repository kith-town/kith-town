/**
 * The edits a page has made and the keeper has not answered yet: kept on the device, so a dead
 * line or a reload loses none, and sent in the order they were made.
 *
 *   - A unit holds at most one edit that was never sent: a later one folds into it. One already
 *     sent may have landed, so a later edit waits behind it as an op of its own.
 *   - An edit refused because another screen's landed first is merged with the newer copy and sent
 *     again. What both changed, each to something else, is the player's to settle (`asks`).
 *   - One the keeper will not take as it is stays here with why, and is not sent again until the
 *     player changes or answers it. Later edits join it, or, where the keeper said `declined`, go
 *     past it while it is set aside (`aside`).
 *
 * It knows no transport and no storage: `createSavedList` gives it HTTP and localStorage, a site
 * with a socket its own.
 */
import { type Clash, valueAt } from './merge'
import { type Aligned, type Asked, meet, overlaps, timeOf, without } from './meet'
import { type Body, fieldsOf, foldOps, type OpInput, patched, sameValue } from './op'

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
  /** It waits for the player, not the keeper, and the edits after it go past it. */
  readonly aside?: Aside | undefined
}

/** Why an edit is set aside: the keeper declined it, or it is the player's side of a question. */
export type Aside = { readonly why: string } | { readonly ask: Clash }

/** Where the waiting edits are kept. Read afresh each time, as a browser's tabs share one place. */
export interface QueueStore {
  /**
   * Every waiting edit, oldest first. Where edits are ever set aside, each comes back with the `was`
   * it was written with.
   */
  readonly read: () => readonly Waiting[]
  /** Replaces a unit's waiting edits. */
  readonly write: (unitId: string, next: readonly Waiting[]) => void
}

/** The keeper's copy of a unit. */
export interface Kept {
  readonly id: string
  readonly seq: number
  readonly body: Body
  /** When it was last changed, epoch ms. Default: the body's `updatedAt`, where that is a number. */
  readonly at?: number | undefined
}

/** What the keeper said of one edit; a throw is no answer, and the edit goes again. */
export type Answer =
  /** It is in, now or from an earlier send; `unit` as it stands, where the keeper said. */
  | { readonly is: 'applied'; readonly unit?: Kept | undefined }
  /** Made on an older copy; `unit` is the newer one. */
  | { readonly is: 'conflict'; readonly unit: Kept }
  /** The unit was deleted elsewhere. */
  | { readonly is: 'gone' }
  /** Not as it is: `why` in the site's words or a code of its own. */
  | { readonly is: 'refused'; readonly why: string }
  /** Not this one, whatever is added to it: it is set aside with why, and later edits carry on. */
  | { readonly is: 'declined'; readonly why: string }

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
   * For a game that names things by their place (the second of two lasers), which moves when one
   * goes: the three bodies with names that stay put, for `merge3` and for the paths of questions,
   * and the way back. Instead of `merge`.
   */
  readonly align?: ((base: Body, mine: Body, theirs: Body) => Aligned) | undefined
  /**
   * Which values that both changed are the player's to settle; for the others the later edit wins
   * (a list with no names in it, a field the site works out itself). Default: all of them.
   */
  readonly asks?: ((clash: Clash, unitId: string) => boolean) | undefined
  /** The player has something to settle. */
  readonly ask?: ((asks: readonly Ask[]) => void) | undefined
  /**
   * Keep each question in `store` instead, as the player's value in an edit set aside (`aside`),
   * written together with the edits it came from. One is open for each value: a later one replaces
   * it, and so does the player changing that value again.
   */
  readonly asksAside?: boolean | undefined
  /** An edit goes on under another id: folded into a later one, or made again on a newer copy. */
  readonly renamed?: ((from: string, to: string) => void) | undefined
  /**
   * For an edit whose values go together, a payment and what it paid for: why it is set aside,
   * whole, where another screen changed one of them too, rather than the rest saved without it.
   * Such an edit folds with no other. One that did fold has `times`.
   */
  readonly together?: ((edit: Waiting) => string | undefined) | undefined
  /** Edits the site made by itself from this source are worked out again, never asked about. */
  readonly isAuto?: ((source: string) => boolean) | undefined
  readonly newId?: (() => string) | undefined
}

export interface Queue {
  /**
   * Keeps an edit, folded into the unit's last where that was never sent. `sent`: it has gone out
   * some other way, unanswered, so it goes again as it is.
   */
  add(op: OpInput, was: Body, sent?: boolean): void
  /** A unit's edits still to be sent, oldest first; every unit's without an id. */
  waiting(unitId?: string): readonly Waiting[]
  /** Those set aside for the player. */
  aside(unitId?: string): readonly Waiting[]
  /**
   * The player's edit of a value is the answer to a question about it, which goes. `add` sees to
   * this; for an edit sent some other way.
   */
  overtake(op: OpInput, was: Body): void
  /** One edit goes from here, answered by the player. */
  drop(opId: string): void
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
  const { store, send, settled, isAuto = () => false } = options
  const rules = {
    ...options,
    isAuto,
    newId: options.newId ?? (() => crypto.randomUUID()),
    asks: (clash: Clash, unitId: string) =>
      (options.ask !== undefined || options.asksAside === true) &&
      options.asks?.(clash, unitId) !== false
  }

  const every = (unitId?: string) => {
    const all = store.read()
    return unitId === undefined ? all : all.filter(w => w.op.unitId === unitId)
  }
  const waiting = (unitId?: string) => every(unitId).filter(w => w.aside === undefined)
  const aside = (unitId?: string) => every(unitId).filter(w => w.aside !== undefined)
  function overtake(op: OpInput, was: Body): void {
    const open = aside(op.unitId).filter(w => w.aside && 'ask' in w.aside)
    if (open.length === 0 || isAuto(op.source)) return
    const next = patched(was, op)
    const { base, mine } = options.align?.(was, next, was) ?? { base: was, mine: next }
    const past = open.flatMap(w => {
      const path = w.aside && 'ask' in w.aside ? w.aside.ask.path : []
      return sameValue(valueAt(base, path), valueAt(mine, path)) ? [] : [w.op.id]
    })
    if (past.length > 0)
      store.write(
        op.unitId,
        every(op.unitId).filter(w => !past.includes(w.op.id))
      )
  }

  /** Replaces a unit's edits still to be sent, and sets more of them aside. */
  function write(unitId: string, next: readonly Waiting[], more: readonly Waiting[] = []) {
    const ids = new Set(more.map(w => w.op.id))
    store.write(unitId, [...aside(unitId).filter(w => !ids.has(w.op.id)), ...more, ...next])
  }

  /** What the page shows of a unit: the keeper's copy, and each waiting edit on top. */
  const shownOn = (body: Body, rest: readonly Waiting[]) =>
    rest.reduce((shown, w) => patched(shown, w.op), body)

  /** Why an edit goes whole or not at all; undefined where its values are each their own. */
  const whole = (w: Waiting) => (isOwn(w) ? undefined : options.together?.(w))

  /** An edit as one made on `kept`, what is to be asked noted; null where that copy has it all. */
  function onto(w: Waiting, kept: Kept, asked: Asked[]): Waiting | null {
    const met = meet(w, kept, rules)
    for (const each of met.asked) {
      // Two edits of one value behind each other: the player's last is the one to offer.
      const same = asked.findIndex(one => sameValue(one.ask.path, each.ask.path))
      asked.splice(same < 0 ? asked.length : same, 1, each)
    }
    if (met.edit && met.edit.op.id !== w.op.id) options.renamed?.(w.op.id, met.edit.op.id)
    return met.edit
  }

  /** Every edit behind one that was answered, made on the copy it left. */
  function follow(
    edits: readonly Waiting[],
    kept: Kept,
    asked: Asked[],
    declined: Waiting[]
  ): Waiting[] {
    let { body } = kept
    let rest = edits
    const out: Waiting[] = []
    for (let w = rest[0]; w !== undefined; w = rest[0]) {
      rest = rest.slice(1)
      const why = w.sent ? undefined : whole(w)
      if (why !== undefined && overlaps(w, body, rules)) {
        declined.push({ ...w, aside: { why } })
        rest = past(rest, w)
        continue
      }
      // Gone out already, it keeps its id: the keeper knows whether it landed.
      const next = w.sent ? w : onto(w, { ...kept, body }, asked)
      if (next === null) continue
      out.push(next)
      body = patched(body, next.op)
    }
    return out
  }

  /** One edit is the player's now; those behind it go on without what it changed. */
  function setAside(w: Waiting, rest: readonly Waiting[], why: string): void {
    const { refused: _, ...one } = w
    write(w.op.unitId, past(rest, w), [{ ...one, aside: { why } }])
  }

  /** The edits behind one that is not to be, as if it had never been. */
  const past = (rest: readonly Waiting[], gone: Waiting) =>
    rest.flatMap(each => (each.sent ? each : (without(each, gone, rules) ?? [])))

  async function run(unitId: string): Promise<void> {
    for (let merges = 0; ; ) {
      const first = waiting(unitId)[0]
      if (first === undefined || first.refused !== undefined) return
      const going: Waiting = { ...first, sent: true }
      write(unitId, [going, ...waiting(unitId).slice(1)])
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
          write(unitId, [{ ...held, refused: answer.why }])
          return
        }
        // One of them may have landed under its own id, and folds into nothing.
        if (rest.some(w => w.sent)) {
          setAside(held, rest, answer.why)
          continue
        }
        const next = rest.reduce(folded, held)
        write(unitId, [next])
        for (const { op } of [held, ...rest])
          if (op.id !== next.op.id) options.renamed?.(op.id, next.op.id)
        continue
      }
      if (answer.is === 'declined') {
        setAside(unsent(going), rest, answer.why)
        continue
      }
      if (answer.is === 'gone') {
        store.write(unitId, [])
        settled(unitId, null, null)
        return
      }
      const { unit } = answer
      if (unit === undefined) {
        merges = 0
        write(unitId, rest)
        continue
      }
      const asked: Asked[] = []
      const declined: Waiting[] = []
      const edits = answer.is === 'applied' ? rest : [unsent(now[0]), ...rest]
      const left = follow(edits, unit, asked, declined)
      const questions = options.asksAside ? asked.map(each => each.edit) : []
      write(unitId, left, [...declined, ...questions])
      settled(unitId, unit, shownOn(unit.body, left))
      if (asked.length > 0) options.ask?.(asked.map(each => each.ask))
      if (answer.is === 'applied') merges = 0
      else if (++merges > MAX_MERGES) throw new Error('another screen keeps saving')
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
  function folded(a: Waiting, b: Pick<Waiting, 'op' | 'times' | 'was'>): Waiting {
    const { refused: _, ...rest } = a
    // What `b` changed and `a` did not started as `b` found it, unless `a` is of a whole body.
    const mine = new Set(fieldsOf(a.op))
    const more = Object.entries(b.was).filter(([field]) => !mine.has(field))
    const isWhole = 'id' in a.was || 'id' in a.op.patch
    const was = isWhole ? a.was : { ...Object.fromEntries(more), ...a.was }
    const op = foldOps(a.op, b.op)
    const times: Record<string, number> = {}
    for (const field of fieldsOf(op))
      times[field] = fieldsOf(b.op).includes(field) ? timeOf(b, field) : timeOf(a, field)
    return { ...rest, was, op: isOwn(b) ? { ...op, source: a.op.source } : op, times }
  }

  /** Whether an edit joins the one before it, rather than waiting behind it as its own. */
  function foldsInto(last: Waiting, op: OpInput, was: Body): boolean {
    if (isOwn(last) !== isOwn({ op })) return false
    if ([last, { op, was, made: 0 }].some(each => whole(each) !== undefined)) return false
    // Made on a copy without the one before it: a list or a record of its would be lost whole.
    const left = patched(last.was, last.op)
    return fieldsOf(last.op).every(
      field =>
        !(field in was) ||
        sameValue(was[field], left[field]) ||
        ![was[field], left[field]].some(value => typeof value === 'object' && value !== null)
    )
  }

  return {
    waiting,
    flush,
    isSending: unitId => (unitId === undefined ? sending.size > 0 : sending.has(unitId)),
    retry(unitId) {
      const [first, ...rest] = waiting(unitId)
      if (first?.refused === undefined) return
      const { refused: _, ...again } = first
      write(unitId, [again, ...rest])
    },
    forget: unitId => store.write(unitId, []),
    aside,
    overtake,
    drop(opId) {
      const unitId = every().find(w => w.op.id === opId)?.op.unitId
      if (unitId === undefined) return
      store.write(
        unitId,
        every(unitId).filter(w => w.op.id !== opId)
      )
    },
    add(op, was, sent = false) {
      overtake(op, was)
      const own = waiting(op.unitId)
      const last = own.at(-1)
      // The player's edit and the site's own stay apart, as only the first is theirs to undo; but
      // one that was refused goes nowhere until what follows is in it.
      if (last && !last.sent && !sent && (last.refused !== undefined || foldsInto(last, op, was))) {
        write(op.unitId, [...own.slice(0, -1), folded(last, { op, was })])
        options.renamed?.(last.op.id, op.id)
        return
      }
      const made = Math.max(Date.now(), (every().at(-1)?.made ?? 0) + 1)
      const next: Waiting = { op, was, made, ...(sent ? { sent } : {}) }
      // One that has gone out goes past a refused one, which it cannot fold into.
      if (last?.refused !== undefined) setAside(last, [...own.slice(0, -1), next], last.refused)
      else write(op.unitId, [...own, next])
    }
  }
}

const unsent = ({ sent: _, ...w }: Waiting): Waiting => w
