/**
 * The bot's Worker: Discord's interactions endpoint, on the kit's `createWorker`,
 * which checks each request's signature, runs the command and never answers a
 * 500. `GET /health` says whether the public key is set.
 */
import { createWorker } from 'kithtown/bot'
import { reportError } from 'kithtown/worker/errors'
import { COMMANDS, FOOTER } from '../commands'
import type { Env } from './env'

export default createWorker<Env>({
  commands: COMMANDS,
  footer: FOOTER,
  // A Workers Issue: the command's name, never who ran it or what they typed.
  onError: (error, context) =>
    reportError(error, {
      evt: 'command',
      name: (context?.interaction?.data as { name?: string } | undefined)?.name
    })
})
