import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, uploadTo } from './api.ts'
import type { Schemas } from './schemas.ts'

export { byKind, finder, kindOne } from '@kithtown/core/kith'

export type WikiRow = Schemas['WikiRow']
export type WikiPage = Schemas['WikiPage']

/** What a page says, as the editor holds it. */
export interface WikiWriting {
  title: string
  kind: string
  summary: string
  body: string
  pictureUrl: string | null
  gmNotes: string
  hidden: boolean
}

interface WikiList {
  pages: WikiRow[]
  mayRun: boolean
  namesakes: { title: string; hidden: string; shown: string }[]
}
export interface WikiEdit {
  id: number
  by: { name: string } | null
  at: number
  gmOnly: boolean
  notesChanged: boolean
  current: boolean
}
type OldPage = Pick<WikiPage, 'title' | 'kind' | 'summary' | 'body' | 'gmNotes' | 'pictureUrl'>

const at = (slug: string, ...rest: (string | number)[]) =>
  ['/api/v1/homes', encodeURIComponent(slug), 'wiki', ...rest.map(encodeURIComponent)].join('/')

/** Every page, or those a search finds. */
export const useWiki = (slug: string, enabled = true, search = '') =>
  useQuery({
    enabled,
    queryKey: ['wiki', slug, 'list', search],
    queryFn: () => api<WikiList>(`${at(slug)}${search ? `?q=${encodeURIComponent(search)}` : ''}`),
    retry: false,
    ...(search ? { placeholderData: keepPreviousData } : {})
  })

export const useWikiPage = (slug: string, page: string) =>
  useQuery({
    queryKey: ['wiki', slug, 'page', page],
    queryFn: () => api<WikiPage>(at(slug, page)),
    retry: false
  })

export const useWikiHistory = (slug: string, page: string, enabled: boolean) =>
  useQuery({
    enabled,
    queryKey: ['wiki', slug, 'page', page, 'history'],
    queryFn: () => api<{ edits: WikiEdit[] }>(at(slug, page, 'history')),
    retry: false
  })

export const useWikiEdit = (slug: string, page: string, edit: number, enabled: boolean) =>
  useQuery({
    enabled,
    queryKey: ['wiki', slug, 'page', page, 'edit', edit],
    queryFn: () => api<OldPage>(at(slug, page, 'history', edit)),
    retry: false
  })

/** Which save a change began from, and its words as they were given. */
export type From = Pick<WikiPage, 'id' | 'version' | 'notesVersion' | 'body'>
const from = ({ id, version, notesVersion }: Omit<From, 'body'>) => ({
  id,
  version,
  ...(notesVersion === null ? {} : { notesVersion })
})
interface Saved {
  slug: string
}

/** Changes to a campaign's wiki. Each answers once what is on screen has been read again. */
export function useWikiEdits(slug: string) {
  const client = useQueryClient()
  // The side counts them, and other pages link here.
  const refresh = () => client.invalidateQueries({ queryKey: ['wiki', slug] })
  return {
    add: useMutation({
      mutationFn: (page: Omit<WikiWriting, 'gmNotes' | 'hidden'> & Partial<WikiWriting>) =>
        api<Saved>(at(slug), { method: 'POST', body: page }),
      onSuccess: refresh
    }),
    save: useMutation({
      mutationFn: ({ page, base, ...words }: Partial<WikiWriting> & { page: string; base: From }) =>
        api<Saved>(at(slug, page), {
          method: 'PUT',
          body: { ...words, ...from(base), given: base.body }
        }),
      // Refused too: what it says now is what to show.
      onSettled: refresh
    }),
    hide: useMutation({
      mutationFn: ({ page, hidden }: { page: string; hidden: boolean }) =>
        api<Saved>(at(slug, page, 'hidden'), { method: 'PUT', body: { hidden } }),
      onSettled: refresh
    }),
    remove: useMutation({
      mutationFn: ({ page, base: { id, version } }: { page: string; base: From }) =>
        api(at(slug, page), { method: 'DELETE', body: { id, version } }),
      // Refused as changed: what it says now is what to show.
      onError: refresh,
      onSuccess: (_said, { page }) => {
        client.removeQueries({ queryKey: ['wiki', slug, 'page', page] })
        void client.invalidateQueries({ queryKey: ['wiki', slug, 'list'] })
      }
    }),
    putBack: useMutation({
      mutationFn: ({ page, edit, base }: { page: string; edit: number; base: From }) =>
        api<Saved>(at(slug, page, 'history', edit), { method: 'POST', body: from(base) }),
      onSettled: refresh
    })
  }
}

/** The longest side of a picture worth keeping: it is shown at 240px, on screens of up to four dots to one. */
const PICTURE_PX = 1200

/** Keeps a picture for a page, no bigger than it is shown, and answers where it is served. */
export async function keepPicture(slug: string, file: File): Promise<string> {
  const to = `/api/v1/homes/${encodeURIComponent(slug)}/wiki-pictures`
  return uploadTo(to, await smaller(file).catch(() => file))
}

async function smaller(file: File): Promise<File> {
  // One that moves would stop.
  if (file.type === 'image/gif') return file
  const picture = await createImageBitmap(file)
  const scale = PICTURE_PX / Math.max(picture.width, picture.height)
  if (scale >= 1 && file.size < 500_000) return file
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(picture.width * Math.min(1, scale))
  canvas.height = Math.round(picture.height * Math.min(1, scale))
  canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/webp', 0.85))
  // A browser that can't write WebP gives a PNG, which can be bigger than what it began with.
  return blob && blob.size < file.size ? new File([blob], file.name, { type: blob.type }) : file
}
