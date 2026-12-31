---
'kithtown': major
---

Campaigns may share a Discord channel. `kithCampaigns` binds the one Kith.town gives a campaign whether or not another has it, and a site keeps its channels by channel and campaign. `kithtown/bot/relay` takes a `game` with `events`, as it does with `stop`, to name the campaign in a shared channel.

| Gone | Instead |
| --- | --- |
| `SiteChannels.holder(channelId)` | `has(id, channelId)`: whether that campaign has it already |
