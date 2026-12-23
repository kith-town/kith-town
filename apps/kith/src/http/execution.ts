/** The request's execution context, or none: Hono throws reading one it was not given (a test's bare `app.fetch`). */
export function executionOf(c: { executionCtx: unknown }): ExecutionContext | undefined {
  try {
    return c.executionCtx as ExecutionContext
  } catch {
    return undefined
  }
}
