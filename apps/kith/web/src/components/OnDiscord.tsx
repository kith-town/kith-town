import { Link } from '@tanstack/react-router'
import { ServerSelect } from './ServerPick.tsx'

/**
 * A campaign's place in its circle's Discord server, in its Settings: its
 * channel, role and voice channel. A circle with no server has none to pick,
 * and its campaigns need none.
 */
export function OnDiscord({
  circleId,
  connected,
  none,
  channel,
  role,
  voice,
  onChannel,
  onRole,
  onVoice
}: {
  circleId: string
  connected: boolean
  /** Known to have no server. Neither while the circles load. */
  none: boolean
  channel: string
  role: string
  voice: string
  onChannel: (id: string) => void
  onRole: (id: string) => void
  onVoice: (id: string) => void
}) {
  if (none)
    return (
      <p className="muted whole">
        It runs on Kith.town without a server. To have sessions and polls posted in one as well,
        connect it in{' '}
        <Link to="/circles/$id/settings" params={{ id: circleId }}>
          its circle’s settings
        </Link>
        .
      </p>
    )
  if (!connected) return null
  return (
    <>
      <div className="field">
        <label htmlFor="cs-discordChannelId">Channel</label>
        <ServerSelect
          circleId={circleId}
          id="cs-discordChannelId"
          what="channel"
          value={channel}
          onChange={onChannel}
        />
      </div>
      <div className="field">
        <label htmlFor="cs-discordRoleId">Role</label>
        <ServerSelect
          circleId={circleId}
          id="cs-discordRoleId"
          what="role"
          value={role}
          onChange={onRole}
        />
      </div>
      <div className="field">
        <label htmlFor="cs-discordVoiceChannelId">Voice channel</label>
        <ServerSelect
          circleId={circleId}
          id="cs-discordVoiceChannelId"
          what="voice"
          value={voice}
          onChange={onVoice}
        />
      </div>
    </>
  )
}
