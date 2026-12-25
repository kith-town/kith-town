import type { Env, OutboxMessage } from '../env.ts'

/**
 * The producer. Everything that creates or changes a session asks for its
 * Discord event to be put up, changed or taken down here. The message carries
 * an id and nothing else, so the projector always reads current state.
 */
export async function enqueueProjection(env: Env, sessionId: string): Promise<void> {
  await send(env, { kind: 'discord.event.upsert', sessionId })
}

export async function enqueueUnprojection(env: Env, sessionId: string): Promise<void> {
  await send(env, { kind: 'discord.event.delete', sessionId })
}

/** Takes down what a campaign now hidden had up, unless it shows again first. */
export async function enqueueHiding(env: Env, sessionId: string): Promise<void> {
  await send(env, { kind: 'discord.event.delete', sessionId, hidden: true })
}

async function send(env: Env, message: OutboxMessage): Promise<void> {
  await env.OUTBOX.send(message)
}
