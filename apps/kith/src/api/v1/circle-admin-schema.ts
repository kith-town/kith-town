import { z } from '@hono/zod-openapi'

/** One of a circle's settings, for its Circle page. Mirrors `SettingField` in src/console/settings.ts. */
export const CircleSetting = z
  .object({
    key: z.string(),
    label: z.string(),
    kind: z.enum(['text', 'number', 'zone', 'channel', 'role', 'person']),
    help: z.string(),
    caveat: z.string().optional(),
    value: z.unknown(),
    fallback: z.unknown(),
    max: z.number().optional(),
    writable: z.boolean()
  })
  .openapi('CircleSetting')

/** One change in a circle, newest first. Mirrors `AuditRow` in src/console/audit.ts, with its line. */
export const CircleChange = z
  .object({
    id: z.string(),
    actorUserId: z
      .string()
      .nullable()
      .openapi({ description: 'Null is Kith.town itself: the clock.' }),
    actorName: z.string().nullable(),
    action: z.string(),
    targetType: z.string(),
    targetId: z.string(),
    detail: z.unknown(),
    createdAt: z.number().int(),
    line: z.string().openapi({ description: 'The change in a plain sentence.' })
  })
  .openapi('CircleChange')
