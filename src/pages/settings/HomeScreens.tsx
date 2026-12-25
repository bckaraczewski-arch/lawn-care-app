import { useState } from 'react'
import { useCompany } from '../../lib/company'
import { HOME_SECTIONS, homeSections, type HomeKind } from '../../lib/settings'
import { MoveButtons, move } from './parts'

export default function HomeScreens() {
  const { roleLabel } = useCompany()
  const screens: { kind: HomeKind; name: string }[] = [
    { kind: 'office', name: `${roleLabel('owner')} and ${roleLabel('secretary').toLowerCase()}` },
    { kind: 'desk', name: roleLabel('receptionist') },
    { kind: 'portal', name: `${roleLabel('client')} portal` },
  ]
  return <>{screens.map((s) => <Screen key={s.kind} {...s} />)}</>
}

/** Every change saves right away. Hidden sections drop to the bottom of the list. */
function Screen({ kind, name }: { kind: HomeKind; name: string }) {
  const { settings, save } = useCompany()
  const [shown, setShown] = useState(() => homeSections(settings, kind))
  const [error, setError] = useState<string | null>(null)
  const all = HOME_SECTIONS[kind]
  const rows = [...shown, ...all.map((s) => s.id).filter((id) => !shown.includes(id))]

  async function change(next: string[]) {
    const before = shown
    setShown(next)
    const failed = await save({ home: { ...settings.home, [kind]: next } })
    setError(failed)
    if (failed) setShown(before)
  }

  return (
    <section className="card">
      <h2>{name}</h2>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="list">
        {rows.map((id) => {
          const label = all.find((s) => s.id === id)!.name
          const at = shown.indexOf(id)
          const on = at >= 0
          return (
            <li key={id}>
              <label className="check">
                <input type="checkbox" checked={on} onChange={() => void change(on ? shown.filter((x) => x !== id) : [...shown, id])} />
                <span className={on ? '' : 'muted'}>{label}</span>
              </label>
              {on && <MoveButtons name={label} index={at} count={shown.length} onMove={(by) => void change(move(shown, at, by))} />}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
