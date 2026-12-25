import { ServerSelect } from './ServerPick.tsx'

/** A campaign's place in its circle's Discord server, in its Settings: its channel and its role. */
export function OnDiscord({
  circleId,
  channel,
  role,
  onChannel,
  onRole
}: {
  circleId: string
  channel: string
  role: string
  onChannel: (id: string) => void
  onRole: (id: string) => void
}) {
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
    </>
  )
}
