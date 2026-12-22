import type { PersonId } from '../people.ts'
import type { Env } from '../env.ts'
import { personOfDiscord } from '../db/users.ts'
import { actorOf, type Interaction, type InteractionUser } from './types.ts'

/** Somebody who clicked or typed: the person they are on Kith, and as Discord names them. */
export interface Acting {
  id: PersonId
  user: InteractionUser
}

/**
 * Who did this. Nothing is written: somebody Kith has never kept gets the id
 * they would have, which no row names yet. A handler that writes about them
 * keeps them first (`rememberUser`).
 */
export async function whoActs(interaction: Interaction, env: Env): Promise<Acting | undefined> {
  const user = actorOf(interaction)
  return user && { id: await personOfDiscord(env, user.id), user }
}
