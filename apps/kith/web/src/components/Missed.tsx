import { Button } from '@kithtown/ui/react/button'
import { useMissed } from '../in-turn.ts'
import { Failed } from './Notice.tsx'

/** Changes refused once the page they were made on was left: said on the page that is up, until closed. */
export function Missed() {
  const [missed, close] = useMissed()
  if (!missed.length) return null
  return (
    <div style={{ padding: 16 }}>
      <Failed>
        <div className="stack gap-8">
          {missed.map(words => (
            <p key={words}>{words}</p>
          ))}
          <div className="row">
            <Button size="sm" onClick={close}>
              Close
            </Button>
          </div>
        </div>
      </Failed>
    </div>
  )
}
