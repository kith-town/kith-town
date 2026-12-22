/**
 * The two names a person has, and the types that keep them apart.
 *
 * A `PersonId` is Kith's own: `users.id`, what every row that belongs to
 * somebody is keyed by. A `DiscordId` is the account they sign in with or
 * attached (`users.discordId`), and somebody may have none. Only a Discord id
 * may be said to Discord, and only a person id may key a row; `db/users.ts`
 * turns one into the other (`personOfDiscord`, `discordOf`).
 *
 * The types catch a mix-up as it is written. A plain string passes for a
 * person id (it is Kith's own, off a cookie or a row), but a `DiscordId`
 * doesn't, and nothing passes for a `DiscordId` without saying so.
 *
 * No imports, so the scripts that use `discord/rest.ts` can load it.
 */
declare const names: unique symbol
export type PersonId = string & { readonly [names]?: 'person' }
export type DiscordId = string & { readonly [names]: 'discord' }

/**
 * What the id of somebody who signed up by email or Google starts with: this
 * and their sign-in account's id, the kit's stand-in (`Identity.discordId`).
 * No Discord id can equal one.
 */
export const STAND_IN = 'account:'

/** Whether the id is a stand-in's, made for somebody with no Discord. */
export const isStandIn = (person: string): boolean => person.startsWith(STAND_IN)

/**
 * The id somebody first met on Discord is given, and the Discord id such a
 * person id stands for: the same characters, until people are keyed by their
 * sign-in account (#360). Only for somebody with no `users` row to read it
 * off; everybody else goes through `db/users.ts`. An account's id stands for
 * no Discord.
 */
export const personIdFor = (discordId: DiscordId): PersonId => discordId as string
export const discordIdIn = (person: PersonId): DiscordId | null =>
  isStandIn(person) || ACCOUNT_ID.test(person) ? null : (person as string as DiscordId)

/** A sign-in account's id (`crypto.randomUUID`): a person's own id once converted (#360). */
const ACCOUNT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** The sign-in account a person with no Discord is: their id, with the stand-in's mark or without. */
export const accountIdIn = (person: PersonId): string =>
  isStandIn(person) ? person.slice(STAND_IN.length) : person

/**
 * How a Discord post names a person: a mention for somebody on Discord, their
 * name in bold for somebody without (there is nobody there to mention).
 */
export function mention(discordId: DiscordId | null, name?: string | null): string {
  return discordId === null ? `**${plainName(name)}**` : `<@${discordId}>`
}

/**
 * A name somebody typed, safe inside a post: one line, its markdown and link
 * brackets and colons escaped, so it can't open a line or a link of its own.
 */
export function plainName(name?: string | null): string {
  const line = (name ?? '').replace(/\s+/g, ' ').trim()
  // The markdown `escapeMarkdown` escapes, and link brackets, block marks
  // and colons too, in one pass.
  return line ? line.replace(/([*_`~|\\[\]<>#:-])/g, '\\$1') : 'Someone'
}

/**
 * What stands for a person's name when Kith has none cached: a mention, which
 * Discord renders as their name, or a plain word for somebody without Discord.
 */
export function unnamed(discordId: DiscordId | null): string {
  return discordId === null ? 'Someone' : `<@${discordId}>`
}
