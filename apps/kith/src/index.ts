import { createApp } from './http/app.ts'
import { handleQueueBatch } from './queue/consumer.ts'
import { handleScheduled } from './cron/scheduled.ts'
import type { Env, OutboxMessage } from './env.ts'
import { nearFetch } from './gateway/index.ts'
import { isNear } from './gateway/near.ts'

export { GuildGovernor } from './do/guild-governor.ts'
export { SessionLock } from './do/session-lock.ts'
export { PollLock } from './do/poll-lock.ts'
export { KithGateway } from './gateway/index.ts'

const app = createApp()

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) =>
    isNear(request) ? nearFetch(request, env, ctx) : app.fetch(request, env, ctx),

  async queue(batch: MessageBatch<OutboxMessage>, env: Env, ctx: ExecutionContext) {
    await handleQueueBatch(batch, env, ctx)
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(handleScheduled(event, env))
  }
} satisfies ExportedHandler<Env, OutboxMessage>
