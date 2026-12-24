import { useRouterState } from '@tanstack/react-router'
import { SideNav } from './SideNav.tsx'

/** The Settings tab's parts, in its order. Each is an id on the page. */
const PARTS = [
  ['campaign', 'Campaign'],
  ['when', 'When and where'],
  ['seats', 'Seats'],
  ['discord', 'Discord'],
  ['page', 'Public page'],
  ['reminders', 'Reminders'],
  ['game-site', 'Game site'],
  ['conclude', 'Break or conclude']
] as const

export function SettingsSide() {
  const at = useRouterState({ select: state => state.location.hash })
  return (
    <SideNav label="On this page">
      <div>
        <h2>On this page</h2>
        {PARTS.map(([id, label]) => (
          <a key={id} href={`#${id}`} aria-current={at === id ? 'location' : undefined}>
            {label}
          </a>
        ))}
      </div>
    </SideNav>
  )
}
