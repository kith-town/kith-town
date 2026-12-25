/** Whom somebody plays: their character, that they have none yet, or that its game site couldn't say. */
export const Character = ({
  name,
  away
}: {
  name: string | null | undefined
  /** The game site that couldn't say, by its name. */
  away?: string | undefined
}) =>
  name ? (
    <>{name}</>
  ) : (
    <span className="muted">{away ? `Couldn’t load from ${away}` : 'No character yet'}</span>
  )
