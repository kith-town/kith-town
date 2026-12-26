import { describe, expect, it } from 'vitest'
import { noteWords } from '../web/release-words.ts'

describe('What’s new', () => {
  it('says a note in plain sentences, and leaves out one nobody would use', () => {
    expect(noteWords('**Agenda.** Each row says how many are coming.')).toBe(
      'Each row says how many are coming.'
    )
    expect(noteWords('You can pick a date.')).toBe('You can pick a date.')
    expect(noteWords('**Less to set up.** Kith.town asks for less.')).toBeNull()
  })
})
