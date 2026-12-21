// What every call to Discord's REST API shares. Not an entry of its own.

export const API = 'https://discord.com/api/v10'

/**
 * Discord asks every client to name itself in this form (a URL and a version),
 * and may block one that does not; workerd's `fetch` sends no User-Agent.
 */
export const USER_AGENT = { 'User-Agent': 'DiscordBot (https://dev.kith.town, 2)' } as const
