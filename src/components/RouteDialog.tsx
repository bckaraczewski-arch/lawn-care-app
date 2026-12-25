import { useMemo, useState } from 'react'
import { MoveButtons, Toggle, move } from '../pages/settings/parts'
import { useCompany } from '../lib/company'
import { formatDay } from '../lib/dates'
import { byRoute } from '../lib/route'
import { supabase } from '../lib/supabase'
import type { JobRow, Team } from '../lib/types'
import { assigneeKey, parseAssignee } from './AssigneeSelect'
import Sheet from './Sheet'

interface Props {
  date: string
  /** Every visit that day. */
  jobs: JobRow[]
  teams: Team[]
  /** Who to show first: an assignee key, or anything else for the first crew with stops. */
  initial: string
  assigneeName: (a: ReturnType<typeof parseAssignee>) => string
  onClose: (changed: boolean) => void
}

/** Put one crew's stops for one day in driving order. */
export default function RouteDialog({ date, jobs, teams, initial, assigneeName, onClose }: Props) {
  const { companyId, statusLabel } = useCompany()
  const crews = useMemo(() => [...new Set(jobs.map(assigneeKey))].filter(Boolean), [jobs])
  const [crew, setCrew] = useState(crews.includes(initial) ? initial : crews[0])
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dayOnly, setDayOnly] = useState(false)

  // A person's phone lists their own stops and their teams' stops together, so they are ordered together.
  const stopsOf = (key: string) => {
    const mine = teams.filter((t) => t.team_members.some((m) => `u:${m.user_id}` === key)).map((t) => `t:${t.id}`)
    return jobs.filter((j) => assigneeKey(j) === key || mine.includes(assigneeKey(j))).sort(byRoute)
  }
  const [stops, setStops] = useState(() => stopsOf(crew))

  async function save() {
    setBusy(true)
    setError(null)
    const ids = stops.map((j) => j.id)
    let { error } = await supabase.rpc('set_stop_order', { cid: companyId, job_ids: ids, remember })
    // Before 0010_stop_order.sql has been run, the order can still be saved for this one day.
    const oldDatabase = error?.code === 'PGRST202'
    if (oldDatabase) {
      const saves = await Promise.all(ids.map((id, i) => supabase.from('jobs').update({ route_order: i + 1 }).eq('id', id)))
      error = saves.find((r) => r.error)?.error ?? null
    }
    setBusy(false)
    if (error) setError(error.message)
    else if (oldDatabase && remember) setDayOnly(true)
    else onClose(true)
  }

  if (dayOnly) {
    return (
      <Sheet onClose={() => onClose(true)}>
        <div className="card form dialog" role="dialog" aria-label="Stop order">
          <h2>Saved for this day only</h2>
          <p>Repeat visits can’t remember the order until the latest database update has been run in Supabase.</p>
          <button className="secondary" onClick={() => onClose(true)}>Close</button>
        </div>
      </Sheet>
    )
  }
  return (
    <Sheet onClose={() => onClose(false)}>
      <div className="card form dialog" role="dialog" aria-label="Stop order">
        <h2>Stop order, {formatDay(date)}</h2>
        <label>Crew
          <select value={crew} onChange={(e) => { setCrew(e.target.value); setStops(stopsOf(e.target.value)) }}>
            {crews.map((k) => <option key={k} value={k}>{assigneeName(parseAssignee(k))}</option>)}
          </select>
        </label>
        <ol className="list stops-order">
          {stops.map((j, i) => (
            <li key={j.id}>
              <span className="num">{i + 1}</span>
              <span className="main">
                <strong>{j.properties?.clients?.name}</strong><br />
                <span className="muted small">{j.properties?.address}, {j.services?.name}{j.status !== 'scheduled' && ` · ${statusLabel(j.status)}`}</span>
              </span>
              <MoveButtons name={j.properties?.clients?.name ?? 'stop'} index={i} count={stops.length} onMove={(by) => setStops(move(stops, i, by))} />
            </li>
          ))}
        </ol>
        {stops.some((j) => j.plan_id) && <Toggle name="Use this order from now on" help="Later repeat visits to these clients take the same places." on={remember} onChange={setRemember} />}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          <button className="accent" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save order'}</button>
          <button className="secondary" onClick={() => onClose(false)}>Close</button>
        </div>
      </div>
    </Sheet>
  )
}
