import { DRAFT_PREFIX as PREFIX } from '../../src/drafts-kept.ts'
import type { Visibility } from './api.ts'

/**
 * A page being written, kept in this browser until it is saved or cancelled,
 * so Back or a reload never loses it. One per page and per account; signing
 * out takes them all away. `updatedAt` is the saved page it was written from,
 * null for a page that wasn't there yet.
 */
export interface PageDraft {
  title: string
  body: string
  visibility: Visibility
  updatedAt: number | null
}

type Writing = Omit<PageDraft, 'updatedAt'>

/** Whether two hold the same writing: nothing to keep, then. Kith trims a title as it saves it. */
export const sameWriting = (a: Writing, b: Writing) =>
  a.title.trim() === b.title.trim() && a.body === b.body && a.visibility === b.visibility

export const draftKey = (userId: string, ...page: string[]): string =>
  PREFIX + [userId, ...page].map(encodeURIComponent).join('/')

export function readDraft(key: string): PageDraft | undefined {
  try {
    const kept = localStorage.getItem(key)
    return kept ? (JSON.parse(kept) as PageDraft) : undefined
  } catch {
    return undefined
  }
}

export function keepDraft(key: string, draft: PageDraft): void {
  try {
    localStorage.setItem(key, JSON.stringify(draft))
  } catch {
    // No room, or storage is off: the page still saves as it always did.
  }
}

/** Takes away `writing`, never what another tab has kept in its place since. */
export function clearDraft(key: string, writing: Writing | undefined): void {
  const kept = readDraft(key)
  if (kept && writing && sameWriting(kept, writing)) localStorage.removeItem(key)
}

/** Words not saved yet, kept the same way: a recap. */
export function readText(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined
  } catch {
    return undefined
  }
}

export function keepText(key: string, text: string): void {
  try {
    localStorage.setItem(key, text)
  } catch {
    // As for a page.
  }
}

export function clearText(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    // Nothing kept.
  }
}

export function clearDrafts(): void {
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(PREFIX)) localStorage.removeItem(key)
  } catch {
    // Nothing kept.
  }
}
