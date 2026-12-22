import { spyOn } from 'bun:test'

/**
 * Every time limit comes in a few milliseconds, so a test can wait one out; `short` keeps
 * them in proportion instead. Undo with what it returns.
 */
export function shortLimits(short = (ms: number): number => Math.min(ms, 5)): () => void {
  const later = globalThis.setTimeout
  const signal = AbortSignal.timeout.bind(AbortSignal)
  const timer = spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms = 0) =>
    later(run, short(ms))) as unknown as typeof setTimeout)
  const timeout = spyOn(AbortSignal, 'timeout').mockImplementation(ms => signal(short(ms)))
  return () => {
    timer.mockRestore()
    timeout.mockRestore()
  }
}

/** A `fetch` that never answers, unless its signal gives up. */
export const silent = (_input: unknown, init?: RequestInit): Promise<Response> =>
  new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
  })
