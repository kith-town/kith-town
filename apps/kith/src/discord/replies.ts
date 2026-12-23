import { InteractionResponseType, MessageFlags } from './types.ts'

export type Json = Record<string, unknown>

/** Said to whoever pressed it, and nobody else. */
export function ephemeral(content: string, components: Json[] = []): Json {
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: { content, flags: MessageFlags.EPHEMERAL, components }
  }
}

/** The one write to an existing message Kith makes: this interaction's own response. */
export function rewrite(content: string, components: Json[] = []): Json {
  return { type: InteractionResponseType.UPDATE_MESSAGE, data: { content, components } }
}

export function retiredPost(): Json {
  return ephemeral('This post is retired, so its buttons don’t do anything now. Try `/upcoming`.')
}
