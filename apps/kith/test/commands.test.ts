import { describe, expect, it } from 'vitest'
import { commands } from '../src/discord/commands.ts'

/**
 * The command surface, as Discord registers it globally (phase 14): seven
 * commands, each about the person asking, so each is offered in any server
 * the bot is in and in a DM with it, and never installed to a person's account.
 */
describe('the global command set', () => {
  it('is seven commands', () => {
    expect(commands.map(c => c.name)).toEqual([
      'upcoming',
      'reschedule',
      'whos-in',
      'campaign',
      'console',
      'stop-sign',
      'x-card'
    ])
  })

  it('offers each in a server and in a DM with the bot, installed to servers only', () => {
    for (const command of commands) {
      expect(command.integration_types, command.name).toEqual([0])
      expect(command.contexts, command.name).toEqual([0, 1])
    }
  })
})
