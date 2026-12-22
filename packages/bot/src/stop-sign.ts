// The stop sign's words in Discord: the same on every bot of the family, so a
// table reads one stop sign wherever it was pressed. Each bot sets them in its
// own design (a container, an embed, a plain message); Kith posts them for a
// table run on Kith, a site's own bot for a table that isn't.
//
// They never say who pressed it (the table never learns; whoever runs the game
// does, from Kith) and never ask why.

/** The stop sign's words, without any Markdown of a bot's own design. */
export interface StopSignWords {
  /** The heading: "Stop sign: the game is paused". */
  readonly title: string
  /** What happened and what to do, naming the game when there is one. */
  readonly body: string
  /** The quiet line under it. */
  readonly note: string
}

/** Discord's Markdown, escaped, so a game's name can't format the alert. */
function escapeMarkdown(text: string): string {
  return text.replace(/([\\*_~`|>#[\]()-])/g, '\\$1')
}

/**
 * The stop sign's words for a game (`stopSignWords('The Age of Umbra')`), or
 * for "the table" with no name. The game's name is escaped for Discord.
 */
export function stopSignWords(game?: string): StopSignWords {
  const where = game?.trim() ? escapeMarkdown(game.trim()) : 'the table'
  return {
    title: 'Stop sign: the game is paused',
    body: `Someone at ${where} pressed the stop sign. Step out of character and check in with each other. Nobody needs to say why.`,
    note: 'Play resumes when the table is ready.'
  }
}

/**
 * The stop sign as one plain message's `content`, for a bot with no design of
 * its own for it: the title in bold behind 🛑, the body, and the note as subtext.
 */
export function stopSignContent(game?: string): string {
  const words = stopSignWords(game)
  return `🛑 **${words.title}**\n${words.body}\n-# ${words.note}`
}

/** Play is on again, for the channel that heard the stop sign: never who took it down. */
export function stopResumedContent(game?: string): string {
  const where = game?.trim() ? escapeMarkdown(game.trim()) : 'the game'
  return `▶️ **The stop sign is down.** ${where.charAt(0).toUpperCase()}${where.slice(1)} is ready to play on.`
}
