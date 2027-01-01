import { Link } from '@tanstack/react-router'
import { type GameSummary, useSignup } from '../api.ts'
import { onDay } from '../format.ts'
import { Failed } from './Notice.tsx'
import { TakeBack } from './TakeBack.tsx'

const since = (at: number | null) => {
  if (!at) return ''
  const day = onDay(at)
  return day === onDay(Date.now() / 1000) ? ' today' : ` on ${day}`
}

/** A campaign you asked to join, on Home until its GM answers: who you wait for, since when, and the way to take it back. */
export function Asked({ game }: { game: GameSummary }) {
  const signup = useSignup({ kind: game.kind, id: game.slug })
  const gm = game.lead?.name ?? 'its GM'
  return (
    <section className="side-box asked">
      <h2>
        <Link to="/campaigns/$slug" params={{ slug: game.slug }} className="title-link">
          {game.name}
        </Link>
      </h2>
      <p className="when">Waiting for {gm}</p>
      <p className="muted">You asked to join{since(game.askedAt)}. You’ll hear in your Inbox.</p>
      <TakeBack
        label="Withdraw request"
        question={`${game.lead?.name ?? 'Its GM'} no longer sees it. You can ask again.`}
        sending={signup.isPending}
        onSure={() => signup.mutate({ action: 'out' })}
      />
      {signup.error ? <Failed>{signup.error.message}</Failed> : null}
    </section>
  )
}
