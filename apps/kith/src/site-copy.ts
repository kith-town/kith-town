/**
 * The site's own words: its front page (a stranger's, and a signed-in
 * person's home), the games hub and the agenda's headings. They are kept here, not in D1, so a change to them is a pull
 * request (docs/CMS.md). The words a person writes about their own tables
 * (a game's tagline, pitch and art) are theirs to edit in the dashboard.
 *
 * Moved here on 13 December 2026 from the `sections` entries imported from
 * EmDash, word for word: kith.town's `/api/v1/copy` served `home`, `games`
 * and `agenda`, and nothing else (no `conduct`, so the rules page kept its
 * own). The site imports this file too, so `/v1/copy` and the pages can't
 * disagree.
 */
export interface SiteCopy {
  title: string | null
  kicker: string | null
  /** Markdown. */
  body: string | null
}

export const SITE_COPY = {
  /**
   * The front page a stranger sees: Kith as a hub for any GM (open sign-up, Jrvs 2026-12-12 mockups),
   * in Jrvs's own voice (Jrvs 2026-12-16: casual, first person, a joke where one fits).
   */
  front: {
    title: 'Scheduling is the real BBEG.',
    kicker: null,
    body: 'Kith.town does the scheduling half of your game on Discord: who’s in, which night, and what happens when somebody bails. Free for any GM. I built it because my own table couldn’t agree on a Tuesday.'
  },
  home: {
    title: 'Everything we’re playing, in one place.',
    kicker: 'Kith.town',
    body: 'Every game gets a home: who’s playing whom, when it’s on next, and whatever the table’s dug up so far.'
  },
  games: {
    title: 'Games',
    kicker: null,
    body: 'Every campaign we’ve got going. Pick one to see who’s playing whom and when it’s on next.'
  },
  agenda: { title: 'Agenda', kicker: null, body: null }
} as const satisfies Record<string, SiteCopy>

/** The word of the front page's title set in ember (Jrvs 2026-12-16). */
export const FRONT_HIGHLIGHT = 'Scheduling'
