/**
 * What's new in other words than its commit messages have: how a merged note starts, and what
 * shows instead of it, or null for nothing: only what a player or a GM would use is listed.
 */
const WORDS: readonly (readonly [start: string, words: string | null])[] = [
  ['**Updates.** Pages no longer', null],
  [
    '**Notes, breaks and holidays.**',
    'GMs can add a note to a session, set the day a break ends, and skip a range of dates.'
  ],
  [
    '**When you can play.**',
    'You can set the days you can usually play, and dates you’re away, on Account.'
  ],
  ['**Create a campaign in one step.**', null],
  ['**Shorter campaign settings.**', 'Campaign settings are split into pages.'],
  [
    '**Wiki.** Every campaign',
    'Every campaign has a wiki for characters, NPCs, places, items and lore. Everyone in the campaign can edit it.'
  ],
  ['**Recaps.** If you were', 'If you were at a session, you can add your own recap.'],
  ['**Ask to join with a message.**', 'You can add a message when you ask to join a campaign.'],
  ['**Less to set up.**', null],
  ['**First dates.**', 'GMs can offer players some first dates and pick one.'],
  [
    "**Open your campaign's game site",
    'Campaigns linked to SalvageUnion.io or Duality.town have a button to it on every tab.'
  ],
  ['**Clearer pages all round.**', null],
  ['**Safety.** Each code of conduct', null],
  [
    '**Safety.** Every campaign',
    'Every campaign has a Safety tab with lines and veils, the Stop Sign, the code of conduct and the suggestion box. It’s on your game site too.'
  ],
  ['**Suggest or report.**', null],
  [
    '**How you sign in.**',
    'You can link Discord, Google and an email to your account. Any of them signs you in on all three sites.'
  ],
  ['**Session 0.**', 'A new campaign’s Overview has a Session 0 checklist for its GM.'],
  ['**Surveys.** Each survey', 'Each survey’s answers have a page of their own.'],
  ['**Lines and veils.**', 'GMs can edit a line or a veil, or switch it between the two.'],
  ['**Easier to read.**', null],
  ['**Forms.** A button', null],
  ['**Sessions.** Saying', null],
  ['**Home and Inbox.**', null],
  ['**Buttons.** Labels', null],
  ['**Words.** Kith.town uses', null],
  ["**What's new.** Changes", null]
]

/** The bold label a note used to start with. */
const LABEL = /^\*\*[^*]+\*\*\s+/

/** A merged note as What's new shows it, in plain sentences, or null to leave it out. */
export function noteWords(note: string): string | null {
  const found = WORDS.find(([start]) => note.startsWith(start))
  return found ? found[1] : note.replace(LABEL, '')
}
