import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCompany } from '../lib/company'
import { money } from '../lib/dates'
import { findSpot, type Spot } from '../lib/geocode'
import { savedMapView, saveMapView, type MapView } from '../lib/mapView'
import { supabase } from '../lib/supabase'
import type { Assignee, JobRow, JobStatus, Property, Team } from '../lib/types'
import { assigneeKey, parseAssignee } from './AssigneeSelect'
import type { MapHandle, MapLeg, MapStop } from './MapCanvas'
import MapViewSwitch from './MapViewSwitch'

// If the code can't be fetched (no signal, or a new version just went out) the rest of the page carries on.
const MapCanvas = lazy(() => import('./MapCanvas').catch(() => ({ default: MapMissing })))
function MapMissing({ onFail }: { onFail: () => void }) {
  useEffect(onFail, [onFail])
  return <></>
}

type Place = Pick<Property, 'id' | 'address' | 'city' | 'state' | 'zip'> & { lat: number | null; lng: number | null; geo_checked_at: string | null }
const PLACE = 'id, address, city, state, zip, lat, lng, geo_checked_at'

// Told apart from each other and from the status colors on the pins.
const LINE_COLORS = ['#5AA9FF', '#C08CFF', '#4FD8D0', '#FF8FC4', '#D8E05A', '#9AA7FF']
const NOBODY = '#8A8A90'
const STATUSES: JobStatus[] = ['scheduled', 'in_progress', 'done', 'skipped']

interface Props {
  /** Today's jobs, already in route order. */
  jobs: JobRow[]
  teams: Team[]
  assigneeName: (a: Assignee) => string
}

/** Today's stops on a map: pins colored by status, and a line through each crew's stops in order. */
export default function StopsMap({ jobs, teams, assigneeName }: Props) {
  const { can, showMoney, statusLabel } = useCompany()
  const canPlace = can('manage_clients')
  const [places, setPlaces] = useState<Map<string, Place> | null>(null)
  const [hidden, setHidden] = useState(false)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState(savedMapView)
  const [crew, setCrew] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [placing, setPlacing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [looking, setLooking] = useState(false)
  const handle = useRef<MapHandle>(null)
  const onFail = useCallback(() => setFailed(true), [])

  const ids = [...new Set(jobs.map((j) => j.property_id))].sort().join()
  useEffect(() => {
    if (!ids) return
    let live = true
    void (async () => {
      const { data, error } = await supabase.from('properties').select(PLACE).in('id', ids.split(','))
      if (!live) return
      // The location columns arrive with migration 0011. Until then there is nothing to show.
      if (error) { setHidden(true); return }
      const found = data as Place[]
      setHidden(false)
      setPlaces(new Map(found.map((p) => [p.id, p])))
      // Each address is looked up once, one at a time, and the answer is saved for everyone.
      const todo = canPlace ? found.filter((p) => p.lat === null && !p.geo_checked_at) : []
      setLooking(todo.length > 0)
      for (const p of todo) {
        let spot: Spot | null
        try {
          spot = await findSpot(p)
        } catch {
          break // No signal or the lookup is down: try again next time.
        }
        if (!live) return
        // Only if nobody changed the address or placed it by hand in the meantime.
        const saved = await supabase.from('properties').update({ ...spot, geo_checked_at: new Date().toISOString() })
          .eq('id', p.id).eq('address', p.address).eq('city', p.city).eq('state', p.state).eq('zip', p.zip).is('lat', null).select(PLACE)
        if (!live) return
        const row = (saved.data as Place[] | null)?.[0]
        if (row) setPlaces((all) => new Map(all).set(row.id, row))
      }
      if (live) setLooking(false)
    })()
    return () => {
      live = false
    }
  }, [ids, canPlace])

  const crews = [...new Set(jobs.map(assigneeKey))].map((id, i) => ({
    id,
    name: assigneeName(parseAssignee(id)),
    color: id ? teams.find((t) => `t:${t.id}` === id)?.color ?? LINE_COLORS[i % LINE_COLORS.length] : NOBODY,
  }))
  const lines = crews.map((c) => `${c.id} ${c.color}`).join()

  const { stops, legs, missing, numbers } = useMemo(() => {
    const stops: MapStop[] = [], legs: MapLeg[] = [], missing: JobRow[] = []
    const numbers = new Map<string, number>(), here = new Map<string, number>()
    for (const c of crews) {
      let last: Spot | null = null
      let n = 0
      for (const j of jobs) {
        if (assigneeKey(j) !== c.id) continue
        if (c.id) numbers.set(j.id, ++n)
        if (crew !== null && crew !== c.id) continue
        const p = places?.get(j.property_id)
        if (!p || p.lat === null || p.lng === null) { if (p) missing.push(j); continue }
        const at = { lat: p.lat, lng: p.lng }
        const same = here.get(j.property_id) ?? 0
        here.set(j.property_id, same + 1)
        stops.push({
          ...at, id: j.id, number: c.id ? String(n) : '?', status: j.status, nudge: same * 26,
          label: `${c.id ? `Stop ${n}` : 'Not assigned'}, ${j.properties?.clients?.name ?? ''}, ${statusLabel(j.status)}`,
        })
        if (last && c.id) legs.push({ from: last, to: at, color: c.color, past: j.status === 'done' || j.status === 'skipped' })
        last = at
      }
    }
    return { stops, legs, missing, numbers }
    // crews is rebuilt every render; lines says when it really changed.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, lines, crew, places, statusLabel])

  if (hidden) return null

  function change(v: MapView) {
    setView(v)
    saveMapView(v)
  }

  function startPlacing(job: JobRow) {
    setError(null)
    setPlacing(job.property_id)
  }

  async function place() {
    const at = handle.current?.center()
    if (!at || !placing) return
    const { data, error } = await supabase.from('properties').update({ ...at, geo_checked_at: new Date().toISOString() }).eq('id', placing).select(PLACE)
    const row = (data as Place[] | null)?.[0]
    if (!row) { setError(error?.message ?? 'That spot couldn’t be saved.'); return }
    setPlaces((all) => new Map(all).set(row.id, row))
    setPlacing(null)
  }

  const job = jobs.find((j) => j.id === selected)
  const placingJob = jobs.find((j) => j.property_id === placing)

  return (
    <section className="stops-map">
      <div className="section-head"><h2>Stops map</h2><MapViewSwitch view={view} onChange={change} /></div>
      {jobs.length === 0 ? <p className="card muted">No stops today. They show up here on a map when you have jobs.</p> : (
        <>
          {crews.length > 1 && (
            <div className="map-crews" role="group" aria-label="Crew routes">
              <button type="button" aria-pressed={crew === null} onClick={() => setCrew(null)}>All</button>
              {crews.map((c) => (
                <button key={c.id || 'none'} type="button" aria-pressed={crew === c.id} onClick={() => { setCrew(c.id); setSelected(null) }}>
                  <i style={{ background: c.color }} />{c.name}
                </button>
              ))}
            </div>
          )}
          <div className="map-box">
            {failed ? <p className="map-note">The map needs the internet, and it couldn’t load. Your stops are still in Today’s jobs.</p>
              : places && (
                <Suspense fallback={<p className="map-note">Loading the map…</p>}>
                  <MapCanvas stops={stops} legs={legs} view={view} selected={selected} onPick={setSelected} placing={!!placing} handleRef={handle} onFail={onFail} />
                </Suspense>
              )}
            {placing && !failed && <span className="map-cross" aria-hidden />}
          </div>

          {placingJob ? (
            <div className="card map-card">
              <div><strong>{placingJob.properties?.clients?.name}</strong><p className="muted small">Move the map until the cross is on {placingJob.properties?.address}, then save.</p></div>
              {error && <p className="error small" role="alert">{error}</p>}
              <div className="row">
                <button type="button" className="accent" onClick={() => void place()}>Save spot</button>
                <button type="button" className="secondary" onClick={() => setPlacing(null)}>Cancel</button>
              </div>
            </div>
          ) : job ? (
            <div className="card map-card" aria-live="polite">
              <div className="row spread nowrap">
                <div>
                  <strong>{job.properties?.clients?.name}</strong>
                  <p className="muted small">{job.properties?.address}{job.properties?.city && `, ${job.properties.city}`}</p>
                  <p className="muted small">{numbers.has(job.id) && `Stop ${numbers.get(job.id)}, `}{job.services?.name}, {assigneeName(job)}</p>
                </div>
                <span className="side">{showMoney && money(job.price)}<span className={`st status-${job.status}`}>{statusLabel(job.status)}</span></span>
              </div>
              <div className="row">
                {job.properties?.clients && <Link className="pill" to={`/clients/${job.properties.clients.id}`}>Open client</Link>}
                {canPlace && !failed && <button type="button" className="link" onClick={() => startPlacing(job)}>Move pin</button>}
              </div>
            </div>
          ) : !failed && (
            <ul className="map-key" aria-label="Pin colors">
              {STATUSES.map((s) => <li key={s} className={`status-${s}`}><i />{statusLabel(s)}</li>)}
            </ul>
          )}

          {!placing && missing.length > 0 && !failed && (looking ? <p className="muted small" role="status">Finding addresses…</p> : (
            <div className="card map-card">
              <strong>{missing.length === 1 ? '1 stop isn’t on the map yet' : `${missing.length} stops aren’t on the map yet`}</strong>
              <ul className="list">
                {missing.map((j) => (
                  <li key={j.id}>
                    <span>{j.properties?.clients?.name}<span className="muted small"> · {j.properties?.address}</span></span>
                    {canPlace && <button type="button" className="link" onClick={() => startPlacing(j)}>Place it</button>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  )
}
