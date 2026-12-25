/**
 * What's new in other words than its commit messages have: how a merged note starts, and what
 * shows instead of it, or null for nothing.
 */
const WORDS: readonly (readonly [start: string, words: string | null])[] = [
  [
    '**Updates.** Pages no longer',
    '**Updates.** Fixed pages losing their styling during an update.'
  ],
  [
    '**Notes, breaks and holidays.**',
    '**Notes, breaks and holidays.** GMs can add a note to a session, set the day a break ends, and skip a range of dates.'
  ],
  [
    '**When you can play.**',
    '**When you can play.** Set the days you can usually play, and the dates you’re away, on Account. Your GMs see them when they pick a date.'
  ],
  [
    '**Create a campaign in one step.**',
    '**Create a campaign in one step.** Creating a campaign takes a name and a game. No circle needed first.'
  ],
  [
    '**Shorter campaign settings.**',
    '**Shorter campaign settings.** Campaign settings are split into pages.'
  ],
  [
    '**Wiki.** Every campaign',
    '**Wiki.** Every campaign has a wiki for characters, NPCs, places, items and lore. Everyone in the campaign can edit it.'
  ],
  [
    '**Ask to join with a message.**',
    '**Ask to join with a message.** You can add a message when you ask to join. This replaces “Interested”.'
  ],
  [
    "**Open your campaign's game site",
    '**Open your campaign’s game site in one press.** Campaigns linked to SalvageUnion.io or Duality.town have a button to it on every tab.'
  ],
  ['**Clearer pages all round.**', '**Phones.** Campaign tabs fit on a phone.'],
  [
    '**Safety.** Every campaign',
    '**Safety.** Every campaign has a Safety tab with lines and veils, the Stop Sign, the code of conduct and the suggestion box. It’s on your game site too.'
  ],
  [
    '**How you sign in.**',
    '**How you sign in.** You can link Discord, Google and an email to your account. Any of them signs you in on all three sites.'
  ],
  [
    '**Easier to read.**',
    '**Easier to read.** Text is larger. Tapping a field on a phone no longer zooms the page.'
  ],
  ['**Forms.** A button', '**Forms.** Forms show what’s missing next to the field.'],
  ['**Words.** Kith.town uses', null],
  ["**What's new.** Changes", null]
]

/** A merged note as What's new shows it, or null to leave it out. */
export function noteWords(note: string): string | null {
  const found = WORDS.find(([start]) => note.startsWith(start))
  return found ? found[1] : note
}
