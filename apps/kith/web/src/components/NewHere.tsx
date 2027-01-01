import { Button } from '@kithtown/ui/react/button'
import { useHomes, useMe } from '../api.ts'

/**
 * Whether somebody has nothing here yet: `new` to Kith.town, or a `circle` with
 * no campaign in it, which they needn't know they have. Undefined while Kith.town is still asked, null for anybody
 * who plays, runs, asked for or waits on something.
 */
export function useNewHere(): 'new' | 'circle' | null | undefined {
  const me = useMe().data
  // Joined since Kith.town was asked who they are: the hub hears of it first.
  const homes = useHomes()
  if (!me || homes.isPending) return undefined
  if (!me.signedIn || me.placed !== false || me.runsTable) return null
  if (!homes.data || homes.data.games.some(game => game.mine)) return null
  return me.circlesRun > 0 ? 'circle' : 'new'
}

/** What to do first, for somebody with nothing here yet. */
export function NewHere({ who }: { who: 'new' | 'circle' }) {
  return (
    <div className="empty stack gap-12">
      <p>
        {who === 'circle'
          ? 'You don’t run a campaign yet.'
          : 'You’re not in a campaign yet. Got an invite? Open the link your GM sent you.'}
      </p>
      <div className="row">
        {who === 'circle' ? (
          <Button variant="primary" href="/campaigns?show=run">
            Create a campaign
          </Button>
        ) : (
          <Button variant="primary" href="/campaigns?show=run">
            Run a campaign
          </Button>
        )}
      </div>
    </div>
  )
}
