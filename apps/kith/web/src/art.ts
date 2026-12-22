/**
 * A campaign's art at the size a card or a row needs: the cut Kith keeps beside every
 * upload (src/cms/media-cuts.ts), never the upload itself, which can run to megabytes.
 */
export function cardArt(url: string | null): string | null {
  return url && /^\/media\/[^/]+$/.test(url) ? `${url}/card` : url
}
