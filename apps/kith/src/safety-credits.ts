/**
 * Whose safety and session zero tools Kith uses (Jrvs, Dec 22: credited, with a
 * link, on the page that uses one). Only the ideas are used, in our own words:
 * the toolkit's credits page states no licence, and the X-Card's text is CC
 * BY-SA. Makers and links are as the toolkit's credits give them. A survey keeps
 * these ids for good, so never remove or rename one.
 */
export const SAFETY_CREDITS = {
  'safety-toolkit': {
    name: 'TTRPG Safety Toolkit',
    by: 'Kienna Shaw and Lauren Bryant-Monk',
    href: 'https://docs.google.com/document/d/1XD1PA7vdPsDIKMjW9b1AzOMoKAhtR2v_T46tVfsMZqI/edit'
  },
  daggerheart: {
    name: 'Session Zero at daggerheart.com',
    by: 'Darrington Press',
    href: 'https://www.daggerheart.com/sessionzero/'
  },
  cats: {
    name: 'The CATS Method',
    by: 'Patrick O’Leary',
    href: 'https://proleary.com/games/the-cats-method/'
  },
  'lines-and-veils': {
    name: 'Lines and Veils',
    by: 'Ron Edwards',
    href: 'https://rpg.stackexchange.com/questions/30906/what-do-the-terms-lines-and-veils-mean'
  },
  'x-card': {
    name: 'The X-Card',
    by: 'John Stavropoulos',
    href: 'https://tinyurl.com/x-card-rpg'
  },
  'open-door': {
    name: 'Open Door',
    by: 'Eirik Fatland',
    href: 'https://leavingmundania.com/2014/02/27/primer-safety-in-roleplaying-games/'
  },
  'stars-and-wishes': {
    name: 'Stars and Wishes',
    by: 'Lu Quade',
    href: 'https://www.gauntlet-rpg.com/blog/stars-and-wishes'
  }
} as const satisfies Record<string, { name: string; by: string; href: string }>

export type SafetyCredit = keyof typeof SAFETY_CREDITS
export const SAFETY_CREDIT_IDS = Object.keys(SAFETY_CREDITS) as [SafetyCredit, ...SafetyCredit[]]
