/**
 * The campaign card another site embeds (`<iframe src="https://kith.town/embed/<campaign>">`).
 * The Worker answers /embed/<campaign> with this page and the campaign's public
 * directory entry already in it (src/http/embed.ts), so the card draws at once
 * and asks Kith for nothing more. Its link opens Kith in a new tab, out of the frame.
 */
import '@kithtown/ui/kith/campaign-card'
import type { CampaignCardData, StCampaignCard } from '@kithtown/ui/kith/campaign-card'
import '@kithtown/ui/themes/lantern.css'
import './embed.css'

const data = document.getElementById('campaign')?.textContent ?? 'null'
const campaign = JSON.parse(data) as CampaignCardData | null
const card = document.querySelector<StCampaignCard>('st-campaign-card')
if (card && campaign) card.campaign = campaign
