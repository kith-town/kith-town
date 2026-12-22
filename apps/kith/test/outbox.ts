/** Bindings that keep what Kith sends instead of sending it. */
import type { Env, OutboxMessage } from '../src/env.ts'

/** A queue that puts each message in the list `kept` answers, read at each send. */
export function outboxInto(kept: () => OutboxMessage[]): Env['OUTBOX'] {
  return {
    send: async (body: OutboxMessage) => void kept().push(body),
    sendBatch: async (batch: Iterable<{ body: OutboxMessage }>) => {
      for (const { body } of batch) kept().push(body)
    }
  } as unknown as Env['OUTBOX']
}

export interface SentEmail {
  to: unknown
  subject: string
  text: string
}

/** An email binding that puts each email in the list `kept` answers. */
export function emailInto(kept: () => SentEmail[]): SendEmail {
  return {
    send: async (message: SentEmail) => {
      kept().push(message)
      return { messageId: `m${kept().length}` }
    }
  } as unknown as SendEmail
}
