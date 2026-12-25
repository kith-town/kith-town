import { describe, expect, it } from 'vitest'
import { eventIdFor } from '../src/ics/event-id.ts'

describe('calendar event ids', () => {
  it('are the same for a session every time, and never move: subscribed calendars hold them', async () => {
    const id = await eventIdFor('session-1')
    expect(id).toBe('i28kkoltjmrfsl5vqftgjh3if0i9dnco')
    expect(await eventIdFor('session-2')).not.toBe(id)
  })
})
