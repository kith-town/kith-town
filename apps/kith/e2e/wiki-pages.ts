/** A page of a campaign's wiki, as `/api/v1` answers it. */
export const wikiPage = (over: object = {}) => ({
  slug: 'oda',
  title: 'Oda Marrow',
  oldTitles: [] as string[],
  kind: 'npc',
  summary: '',
  pictureUrl: null as string | null,
  hidden: false,
  player: null as object | null,
  body: '',
  gmNotes: null as string | null,
  id: 'p1',
  version: 'v1',
  notesVersion: null as string | null,
  changedBy: { id: 'bram', name: 'Bram', avatarUrl: null },
  changedAt: 1_760_000_000,
  sheetUrl: null as string | null,
  played: false,
  mayWrite: true,
  mayRun: false,
  mentions: [] as object[],
  ...over
})

export const wikiList = (pages: object[], mayRun = false, namesakes: object[] = []) => ({
  pages,
  mayRun,
  namesakes
})
