import { useCampaignRecord } from '../api.ts'
import { Unloaded } from './Notice.tsx'

/** How often each of them came, for whoever runs the campaign and nobody else. */
export function Attendance({ id }: { id: string }) {
  const record = useCampaignRecord(id)
  const data = record.data
  return (
    <>
      <Unloaded what="Attendance" query={record} />
      {data ? (
        <section className="panel">
          <div className="panel-head label">
            <h2>Attendance</h2>
          </div>
          <div className="panel-body">
            {data.members.length ? (
              <ul className="plan-list">
                {data.members.map(m => (
                  <li key={m.userId}>
                    <strong>{m.name}</strong>
                    <span className="muted num">
                      {m.played
                        ? `Came to ${m.attended} of ${m.played}`
                        : data.sessions.length
                          ? 'Not written down yet'
                          : 'Nothing played yet'}
                      {m.played && m.rate !== null ? ` (${Math.round(m.rate * 100)}%)` : ''}
                      {m.noShowStreak > 1
                        ? ` · said in and didn’t come the last ${m.noShowStreak}`
                        : ''}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Nobody’s on it yet.</p>
            )}
          </div>
        </section>
      ) : null}
    </>
  )
}
