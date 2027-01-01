import { useId, useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { Dialog } from '@kithtown/ui/react/dialog'
import { REPORT_MAX } from '../../../src/report-max.ts'
import { useMe, type CampaignHome } from '../api.ts'
import { useReport } from '../blocks.ts'
import { useMissing } from '../missing.tsx'
import { BlockPerson } from './BlockPerson.tsx'
import { Failed } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'

/** At the foot of a campaign somebody else runs: report it to Kith.town, or block its GM. */
export function BlockOrReport({ home }: { home: CampaignHome }) {
  const { id, name, lead } = home.listing
  const me = useMe().data
  const [asking, setAsking] = useState<'report' | 'block' | null>(null)
  const [said, setSaid] = useState('')
  const gm = me?.signedIn && lead && lead.id !== me.user.id ? lead : null
  return (
    <div className="stack gap-8">
      <div className="row gap-8">
        <Button size="sm" variant="quiet" onClick={() => setAsking('report')}>
          Report this campaign
        </Button>
        {gm ? (
          <Button size="sm" variant="quiet" onClick={() => setAsking('block')}>
            Block {gm.name}
          </Button>
        ) : null}
      </div>
      <p className="muted" role="status">
        {said}
      </p>
      <Report
        open={asking === 'report'}
        slug={id}
        name={name}
        onClose={() => setAsking(null)}
        onSent={() => {
          setAsking(null)
          setSaid('Thanks. Your report is sent within the hour.')
        }}
      />
      <BlockPerson
        person={asking === 'block' ? gm : null}
        onClose={() => setAsking(null)}
        onDone={setSaid}
      />
    </div>
  )
}

function Report({
  open,
  slug,
  name,
  onClose,
  onSent
}: {
  open: boolean
  slug: string
  name: string
  onClose: () => void
  onSent: () => void
}) {
  const field = useId()
  const report = useReport(slug)
  const [text, setText] = useState('')
  const needs = useMissing({ [field]: !text.trim() && 'Say what’s wrong first.' })
  return (
    <Dialog open={open} heading={`Report ${name}`} onStClose={onClose}>
      <div className="stack gap-12">
        <p className="muted">
          This gets emailed to me with your name and your email, if you have one here. The GM isn’t
          told.
        </p>
        <div className="field">
          <label htmlFor={field}>What’s wrong?</label>
          <textarea
            id={field}
            {...needs.mark(field)}
            rows={5}
            maxLength={REPORT_MAX}
            value={text}
            onChange={e => setText(e.target.value)}
          />
          {needs.say(field)}
        </div>
        {report.error ? <Failed>{report.error.message}</Failed> : null}
      </div>
      <Button slot="actions" onClick={onClose}>
        Cancel
      </Button>
      <SendButton
        slot="actions"
        variant="primary"
        sending={report.isPending}
        onClick={() => {
          if (!needs.ready()) return
          report.mutate(text.trim(), {
            onSuccess: () => {
              setText('')
              onSent()
            }
          })
        }}
      >
        Send
      </SendButton>
    </Dialog>
  )
}
