/** A campaign's art, small, beside its name; the seats lattice where it has none. */
export function CampaignThumb({ url }: { url: string | null }) {
  return (
    <span className="campaign-thumb" aria-hidden="true">
      {url ? <img src={url} alt="" loading="lazy" /> : null}
    </span>
  )
}
