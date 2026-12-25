import { useHomes } from '../api.ts'

/** Games people often run, offered as they type. Anything else can be typed. */
const KNOWN = [
  'Blades in the Dark',
  'Call of Cthulhu',
  'Cyberpunk RED',
  'Daggerheart',
  'Delta Green',
  'Dungeons & Dragons',
  'Fate',
  'Lancer',
  'Monster of the Week',
  'Mothership',
  'Pathfinder',
  'Salvage Union',
  'Shadowdark',
  'Vampire: The Masquerade'
]

/** The game a campaign plays, in its GM's words, with the ones they play already and well-known ones suggested. */
export function GameSystem({
  id,
  value,
  onChange
}: {
  id: string
  value: string
  onChange: (system: string) => void
}) {
  const own = (useHomes().data?.games ?? []).flatMap(({ mine, runs, label }) =>
    (mine || runs) && label ? [label] : []
  )
  return (
    <>
      <input
        id={id}
        value={value}
        maxLength={80}
        list={`${id}-known`}
        autoComplete="off"
        onChange={e => onChange(e.target.value)}
      />
      <datalist id={`${id}-known`}>
        {[...new Set([...own, ...KNOWN])].map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </>
  )
}
