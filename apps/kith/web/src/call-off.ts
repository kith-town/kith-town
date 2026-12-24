import { comingDay } from './format.ts'

/** The one name for it, on every button that does it. */
export const CALL_OFF = 'Call off session'

/** The one question before it, from the Inbox or the session itself. `name` is the session's: "Session 5". */
export const callOffAsk = (name: string, startsAt: number, tellsDiscord: boolean) => ({
  heading: `Call off ${name}, ${comingDay(startsAt)}?`,
  message: `It comes off everyone’s calendar${
    tellsDiscord ? ', and Kith.town says so in the campaign’s Discord channel' : ''
  }. You can put it back on until it was due to start.`,
  label: CALL_OFF,
  keep: 'Keep session'
})
