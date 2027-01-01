/** What a campaign's Settings keep behind links of their own, by address: `/campaigns/<slug>/settings/<part>`. */
export const PARTS = {
  page: 'Public page',
  conduct: 'Code of conduct',
  discord: 'Discord',
  reminders: 'Reminders and calendar',
  more: 'More'
} as const
export type Part = keyof typeof PARTS
export const isPart = (part: string): part is Part => Object.hasOwn(PARTS, part)

/** Where each part was while Settings were one page: `/settings#seats` is still linked to. */
export const partWas = (hash: string): { part: Part; hash: string } | null =>
  hash === 'seats' || hash === 'game-site'
    ? { part: 'more', hash }
    : hash === 'page' || hash === 'discord' || hash === 'reminders'
      ? { part: hash, hash: '' }
      : null
