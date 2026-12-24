// Kith's gateway as a site calls it (see ./index.ts).
import type { KithBinding, KithClient } from '@kithtown/client'
import { kithGateway } from '@kithtown/client'

/** How long a call to Kith may take before Kith counts as away. */
export const KITH_TIMEOUT_MS = 8_000

/** Kith did not answer in time: what it was asked may be done all the same. */
export class KithTimeout extends Error {
  override name = 'KithTimeout'
}

/**
 * Kith's gateway (`KITH`, a service binding) as `viewer` ({@link KITH_PERSON}; undefined for
 * nobody in particular): a
 * call that outlasts `timeoutMs` fails, so a slow Kith never holds a page.
 */
export function siteGateway(
  kith: KithBinding,
  viewer: string | undefined,
  timeoutMs: number = KITH_TIMEOUT_MS
): KithClient {
  return kithGateway(
    {
      fetch: request =>
        new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new KithTimeout('Kith.town did not answer in time')),
            timeoutMs
          )
          // Read whole inside the deadline, so a body that stalls after its headers fails too.
          kith
            .fetch(request)
            .then(async response => {
              const body = await response.arrayBuffer()
              // A 204 (and the like) may carry no body, not even an empty one.
              return new Response(body.byteLength === 0 ? null : body, response)
            })
            .then(resolve, reject)
            .finally(() => clearTimeout(timer))
        })
    },
    viewer
  )
}
