import { errorMessage, readAnswer } from './answer.ts'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

/**
 * The connection failing, in words: the browser's own (“Failed to fetch”) help
 * nobody. A press may have arrived and only its answer been lost, so unless there
 * was no connection to begin with, nobody is told just to press again.
 */
const cutOff = (method: string, offline: boolean) =>
  method === 'GET'
    ? 'Kith.town couldn’t be reached. Check your connection and try again.'
    : offline
      ? 'That didn’t send. Check your connection and try again.'
      : 'Kith.town didn’t answer, so that may not have saved. Check in a new tab before you try again.'

export async function api<T>(
  path: string,
  init: {
    method?: string
    body?: unknown
    cache?: RequestCache
    signal?: AbortSignal
    keepalive?: boolean
  } = {}
): Promise<T> {
  const { body, ...rest } = init
  const offline = !navigator.onLine
  const lost = (error: unknown): never => {
    throw error instanceof TypeError ? new Error(cutOff(rest.method ?? 'GET', offline)) : error
  }
  const response = await fetch(path, {
    ...rest,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  }).catch(lost)
  const parsed = readAnswer(await response.text().catch(lost))
  if (!response.ok || parsed === undefined)
    throw new ApiError(
      parsed === undefined ? 502 : response.status, // a proxy's 404 page isn't Kith's
      errorMessage(parsed) ?? 'Kith.town couldn’t answer that. Give it a sec and try again.'
    )
  return parsed as T
}
