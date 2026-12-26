import { useCampaignConduct } from '../conduct.ts'
import { Markdown } from '../markdown.tsx'

/** What a campaign goes by, a box for each: its GMs' own, then the campaign's. No box for one nobody has written. */
export function CampaignConduct({ slug }: { slug: string }) {
  const { data } = useCampaignConduct(slug)
  if (!data || (data.campaign === null && data.gms.length === 0)) return null
  return (
    <div className="stack gap-24" id="conduct">
      {data.gms.map(gm => (
        <Box
          key={gm.id}
          title="GM general code of conduct"
          from={`From ${gm.name}, for every campaign they run`}
          body={gm.body}
        />
      ))}
      {data.campaign === null ? null : (
        <Box title="Game-specific code of conduct" body={data.campaign} />
      )}
    </div>
  )
}

function Box({ title, from, body }: { title: string; from?: string; body: string }) {
  return (
    <section className="panel">
      <h2 className="panel-head label">{title}</h2>
      <div className="panel-body stack">
        {from ? <p className="muted">{from}</p> : null}
        <div className="prose">
          <Markdown source={body} />
        </div>
      </div>
    </section>
  )
}
