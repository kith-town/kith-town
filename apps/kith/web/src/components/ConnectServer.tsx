import { useCircles, useConnectServer } from '../api.ts'
import { Failed } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'

const CONNECTED: Record<string, { text: string; error?: true }> = {
  connected: {
    text: 'You’re hooked up. Kith.town’s commands show up in your server within the hour.'
  },
  taken: {
    text: 'That server already belongs to another circle, and a server only gets one.',
    error: true
  },
  already: { text: 'This circle has its server already.', error: true },
  cancelled: { text: 'Nothing added, since Discord’s page got cancelled.', error: true },
  failed: { text: 'Discord didn’t confirm which server that was. Try again.', error: true }
}

/**
 * A circle with no server yet: the button that adds Kith's bot to yours.
 * Discord lets only somebody who may manage a server add a bot to it, and asks
 * which server; Kith then learns which one it was. Back here, a line says how it went.
 */
export function ConnectServer({ id }: { id: string }) {
  const circle = useCircles().data?.find(c => c.id === id)
  const connect = useConnectServer(id)
  const outcome =
    typeof window === 'undefined'
      ? null
      : new URLSearchParams(window.location.search).get('connect')
  const said = outcome ? CONNECTED[outcome] : undefined
  return (
    <>
      {said?.error ? (
        <Failed>{said.text}</Failed>
      ) : said ? (
        <p className="notice" role="status">
          {said.text}
        </p>
      ) : null}
      {circle && !circle.connected ? (
        <section className="panel">
          <div className="panel-head label">
            <h2>Discord server (optional)</h2>
          </div>
          <div className="panel-body stack gap-8">
            <p className="muted">
              Everything works without one. If your group has a Discord server, connect it and
              Kith.town’s bot posts your sessions, polls and reminders there too. You’ll need
              permission to manage the server.
            </p>
            <div className="row">
              <SendButton
                variant="primary"
                sending={connect.isPending}
                onClick={() => connect.mutate()}
              >
                Connect a Discord server
              </SendButton>
            </div>
            {connect.error ? <Failed>{connect.error.message}</Failed> : null}
          </div>
        </section>
      ) : null}
    </>
  )
}
