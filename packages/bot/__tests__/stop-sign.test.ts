import { stopSignWords } from '../src/stop-sign'
import { stopSignContent } from '../src/stop-sign'
import { stopResumedContent } from '../src/stop-sign'
import { describe, expect, test } from 'bun:test'

describe('stopSignWords', () => {
  test('names the game, never who pressed it, and asks no reason', () => {
    const words = stopSignWords('The Age of Umbra')
    expect(words.title).toBe('Stop Sign: the game is paused')
    expect(words.body).toContain('Someone at The Age of Umbra pressed the Stop Sign.')
    expect(words.body).toContain('Nobody needs to say why.')
    expect(words.note).toBe('Play resumes when the table is ready.')
  })

  test('says "the table" with no game, or a blank one', () => {
    expect(stopSignWords().body).toContain('Someone at the table pressed')
    expect(stopSignWords('  ').body).toContain('Someone at the table pressed')
  })

  test('is the X-Card where the game calls it that, up and down', () => {
    const words = stopSignWords('Umbra', { xCard: true })
    expect(words.title).toBe('X-Card: the game is paused')
    expect(words.body).toContain('Someone at Umbra pressed the X-Card.')
    expect(stopResumedContent('Umbra', { xCard: true })).toContain('The X-Card is down.')
    expect(stopResumedContent('Umbra')).toContain('The Stop Sign is down.')
  })

  test("escapes a game's name so it can't format the alert", () => {
    expect(stopSignWords('*Big* _Game_').body).toContain('Someone at \\*Big\\* \\_Game\\_ pressed')
  })
})

describe('stopSignContent', () => {
  test('is one message: bold title, the body, the note as subtext', () => {
    expect(stopSignContent('Arcs')).toBe(
      '🛑 **Stop Sign: the game is paused**\nSomeone at Arcs pressed the Stop Sign. Step out of character and check in with each other. Nobody needs to say why.\n-# Play resumes when the table is ready.'
    )
  })
})
