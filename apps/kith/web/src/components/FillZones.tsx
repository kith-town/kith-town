import { useEffect } from 'react'
import { useCircleSettingEdit, useCircles } from '../api.ts'
import { browserZone } from '../zone.ts'

/**
 * A circle a game site made for its GM has no time zone, and would run on the
 * default. The first time its owner is here in a browser, it takes theirs. One
 * that is set is never touched, whatever this browser last read of it, and the
 * setting moves no session already made.
 */
export function FillZones() {
  const circles = useCircles().data ?? []
  return circles
    .filter(circle => circle.role === 'owner' && circle.timezoneSet === false)
    .map(circle => <FillZone key={circle.id} circleId={circle.id} />)
}

function FillZone({ circleId }: { circleId: string }) {
  const { mutate } = useCircleSettingEdit(circleId)
  useEffect(() => {
    const zone = browserZone()
    if (zone) mutate({ key: 'timezone', value: zone, onlyIfUnset: true })
  }, [mutate])
  return null
}
