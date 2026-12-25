import { and, eq } from 'drizzle-orm'
import { PERSON_NO_EMAIL } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

/**
 * Whether somebody has said how they want to hear about sessions. Email is off unless they
 * ask for it, so off alone doesn't say whether anybody asked them: "Keep it on Kith.town", or
 * turning it off on Account, is kept in the trail, and the question isn't put again.
 */
export async function saidNoEmail(env: Env, person: PersonId): Promise<boolean> {
  const { auditLog } = schema
  const row = await db(env)
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.targetType, 'user'),
        eq(auditLog.targetId, person),
        eq(auditLog.action, PERSON_NO_EMAIL)
      )
    )
    .get()
  return row !== undefined
}

export async function noteNoEmail(env: Env, person: PersonId): Promise<void> {
  if (await saidNoEmail(env, person)) return
  await db(env).insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorUserId: person,
    action: PERSON_NO_EMAIL,
    targetType: 'user',
    targetId: person
  })
}
