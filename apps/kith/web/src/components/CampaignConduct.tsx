import { useCampaignConduct } from '../conduct.ts'
import { Markdown } from '../markdown.tsx'

/** What a campaign goes by: its own code of conduct, then each of its GMs'. Nothing when none has one. */
export function CampaignConduct({ slug }: { slug: string }) {
  const { data } = useCampaignConduct(slug)
  if (!data || (data.campaign === null && data.gms.length === 0)) return null
  return (
    <section className="panel conduct" id="conduct">
      <h2 className="panel-head label">Code of conduct</h2>
      <div className="panel-body stack">
        {data.campaign === null ? null : <One title="For this campaign" body={data.campaign} />}
        {data.gms.map(gm => (
          <One key={gm.id} title={`From ${gm.name}, for every campaign they run`} body={gm.body} />
        ))}
      </div>
    </section>
  )
}

function One({ title, body }: { title: string; body: string }) {
  return (
    <details>
      <summary>{title}</summary>
      <div className="prose">
        <Markdown source={body} />
      </div>
    </details>
  )
}
