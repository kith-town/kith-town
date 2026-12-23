import { useEmailReminders, useSetEmailReminders } from '../account.ts'

/**
 * Offered on joining to somebody Kith.town can only reach on its own pages: no
 * Discord, and no emails asked for. Never ticked for them (Jrvs, 2026-12-16).
 */
export function EmailMe() {
  const choice = useEmailReminders()
  const set = useSetEmailReminders()
  // Turned on before this: there is nothing to offer.
  if (!choice.data?.address || (choice.data.emailReminders && set.isIdle)) return null
  const on = set.isPending ? set.variables : choice.data.emailReminders
  return (
    <div className="stack" style={{ gap: 4 }}>
      <label className="check">
        <input
          type="checkbox"
          checked={on}
          onChange={event => {
            if (!set.isPending) set.mutate(event.target.checked)
          }}
        />{' '}
        Email me before each session
      </label>
      <p className="muted" style={{ fontSize: 13 }}>
        It covers date polls and changes too, for every campaign you’re in. You can change this in{' '}
        <a href="/account">Your account</a>.
      </p>
      {set.error ? (
        <p className="notice error" role="alert">
          {set.error.message}
        </p>
      ) : null}
    </div>
  )
}
