import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { money, today } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { JOB_SELECT, STATUS_LABEL, type JobRow, type JobStatus } from '../lib/types'
import { useCompanyLookups } from '../lib/useCompanyData'

export default function Home() {
  const { active } = useAuth()
  return active?.role === 'owner' ? <OwnerHome /> : <CrewToday />
}

function useTodayJobs(crewOnly: boolean) {
  const { active, session } = useAuth()
  const [jobs, setJobs] = useState<JobRow[]>([])
  const load = useCallback(async () => {
    if (!active) return
    let q = supabase
      .from('jobs')
      .select(JOB_SELECT)
      .eq('company_id', active.company_id)
      .eq('scheduled_date', today())
      .neq('status', 'canceled')
      .order('route_order')
      .order('created_at')
    if (crewOnly && session) q = q.eq('crew_user_id', session.user.id)
    const { data } = await q
    setJobs((data as JobRow[]) ?? [])
  }, [active, session, crewOnly])
  useEffect(() => {
    void load()
  }, [load])
  return { jobs, reload: load }
}

function OwnerHome() {
  const { active } = useAuth()
  const { jobs } = useTodayJobs(false)
  const { memberName } = useCompanyLookups()
  const done = jobs.filter((j) => j.status === 'done')
  const firstName = active?.full_name.split(' ')[0]

  return (
    <div className="page">
      <h1>{firstName ? `Hi, ${firstName}` : 'Welcome'}</h1>
      <div className="stats">
        <div className="card"><span className="big">{jobs.length}</span><span className="muted small">jobs today</span></div>
        <div className="card"><span className="big">{done.length}</span><span className="muted small">done</span></div>
        <div className="card"><span className="big">{money(done.reduce((s, j) => s + Number(j.price), 0))}</span><span className="muted small">completed today</span></div>
      </div>
      <section className="card">
        <div className="row spread"><h2>Today</h2><Link to="/schedule">Full schedule</Link></div>
        {jobs.length === 0 ? <p className="muted small">No jobs today.</p> : (
          <ul className="list">
            {jobs.map((j) => (
              <li key={j.id}>
                <span>
                  <strong>{j.properties?.clients?.name}</strong> · {j.services?.name}
                  <span className="muted small"> · {memberName(j.crew_user_id)}</span>
                </span>
                <span className={`badge status-${j.status}`}>{STATUS_LABEL[j.status]}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="muted small"><Link to="/team">Invite crew members</Link> so they see their jobs on their phones.</p>
    </div>
  )
}

function CrewToday() {
  const { jobs, reload } = useTodayJobs(true)
  const [open, setOpen] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const remaining = jobs.filter((j) => j.status === 'scheduled' || j.status === 'in_progress').length

  async function setStatus(job: JobRow, status: JobStatus) {
    setError(null)
    const patch: Record<string, unknown> = { status }
    if (status === 'in_progress') patch.started_at = new Date().toISOString()
    if (status === 'done') patch.completed_at = new Date().toISOString()
    if (notes[job.id] !== undefined) patch.crew_notes = notes[job.id]
    const { error } = await supabase.from('jobs').update(patch).eq('id', job.id)
    if (error) setError(error.message)
    else void reload()
  }

  return (
    <div className="page">
      <h1>Today's route</h1>
      <p className="muted">{jobs.length ? `${remaining} of ${jobs.length} left` : 'No jobs assigned to you today.'}</p>
      {error && <p className="error">{error}</p>}
      {jobs.map((j, i) => {
        const p = j.properties
        const addr = [p?.address, p?.city].filter(Boolean).join(', ')
        const isOpen = open === j.id
        return (
          <section key={j.id} className={`card stop status-${j.status}`}>
            <button className="stop-head" onClick={() => setOpen(isOpen ? null : j.id)}>
              <span className="num">{i + 1}</span>
              <span>
                <strong>{p?.clients?.name}</strong>
                <span className="small">{j.services?.name} · {addr}</span>
              </span>
              <span className={`badge status-${j.status}`}>{STATUS_LABEL[j.status]}</span>
            </button>
            {isOpen && (
              <div className="form">
                {p?.gate_code && <p><strong>Gate code:</strong> {p.gate_code}</p>}
                {(p?.notes || j.notes) && <p className="small">{[p?.notes, j.notes].filter(Boolean).join(' · ')}</p>}
                <div className="row">
                  <a className="pill" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`} target="_blank" rel="noreferrer">Directions</a>
                  {p?.clients?.phone && <a className="pill" href={`tel:${p.clients.phone}`}>Call client</a>}
                </div>
                <label>Notes for the office
                  <textarea rows={2} value={notes[j.id] ?? j.crew_notes} onChange={(e) => setNotes({ ...notes, [j.id]: e.target.value })} />
                </label>
                <div className="row">
                  {j.status === 'scheduled' && <button onClick={() => setStatus(j, 'in_progress')}>Start</button>}
                  {(j.status === 'scheduled' || j.status === 'in_progress') && <button onClick={() => setStatus(j, 'done')}>Mark done</button>}
                  {j.status === 'scheduled' && <button className="secondary" onClick={() => setStatus(j, 'skipped')}>Skip</button>}
                  {(j.status === 'done' || j.status === 'skipped') && <button className="secondary" onClick={() => setStatus(j, 'scheduled')}>Undo</button>}
                </div>
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
