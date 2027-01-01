import { Navigate, useParams, useRouterState } from '@tanstack/react-router'

/** Where each of a campaign's old tabs is now, and the page of Settings that was one. */
const NOW = {
  roster: { to: '/campaigns/$slug/party' },
  record: { to: '/campaigns/$slug/sessions', hash: 'past' },
  surveys: { to: '/campaigns/$slug/surveys' },
  reminders: { to: '/campaigns/$slug/settings/$part', part: 'reminders' },
  page: { to: '/campaigns/$slug/settings/$part', part: 'page' },
  campaign: { to: '/campaigns/$slug/settings' }
} as const

/**
 * An address under `/tables/<id>`, from before a campaign had one page: Discord has years of them.
 * One nobody knows any more opens the campaign.
 */
export function Moved() {
  const { id: slug = '', _splat = '' } = useParams({ strict: false })
  const hash = useRouterState({ select: state => state.location.hash })
  const [tab = '', sessionId] = _splat.split('/')
  if (tab === 'sessions')
    return sessionId ? (
      <Navigate to="/campaigns/$slug/sessions/$sessionId" params={{ slug, sessionId }} replace />
    ) : (
      <Navigate to="/campaigns/$slug/sessions" params={{ slug }} replace />
    )
  const now = tab in NOW ? NOW[tab as keyof typeof NOW] : { to: '/campaigns/$slug' as const }
  return (
    <Navigate
      {...now}
      params={{ slug, ...('part' in now ? { part: now.part } : {}) }}
      hash={hash || ('hash' in now ? now.hash : '')}
      replace
    />
  )
}
