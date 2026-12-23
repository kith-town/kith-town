/**
 * What the web app keeps writing not saved yet under, in the browser (`web/src/drafts.ts`):
 * `<prefix><person>/<page…>`, each part encoded. Shared with the sign-out page, which looks
 * for it (`src/console/sign-out-page.ts`), so no Worker imports here.
 */
export const DRAFT_PREFIX = 'kith.draft:'
