/** The page before this one, for a note about it (Suggest or report). */
let last = '/feedback/'

export const noteCameFrom = (path: string | undefined): void => {
  if (path && path !== '/feedback') last = path
}

export const cameFrom = (): string => last
