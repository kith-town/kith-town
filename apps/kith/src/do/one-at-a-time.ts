import { DurableObject } from 'cloudflare:workers'
import type { Env } from '../env.ts'

/**
 * A Durable Object that does one piece of work at a time. The input gate alone is not
 * enough: it reopens across non-storage I/O, and every read and write behind these
 * locks is a D1 call. So the work is chained explicitly.
 */
export abstract class OneAtATime extends DurableObject<Env> {
  private chain: Promise<unknown> = Promise.resolve()

  protected serialise<T>(work: () => Promise<T>): Promise<T> {
    const next = this.chain.then(work)
    this.chain = next.catch(() => undefined)
    return next
  }
}
