import type { CSSProperties, ReactNode } from 'react'
import { Link } from '@tanstack/react-router'

/** A link to a campaign's home base. */
export function ToCampaign({
  id,
  ...rest
}: {
  id: string
  children: ReactNode
  className?: string
  style?: CSSProperties
  /** For a link placed inside a kit element's named slot (a day of `<st-month>`). */
  slot?: string
}) {
  return <Link to="/campaigns/$slug" params={{ slug: id }} {...rest} />
}
