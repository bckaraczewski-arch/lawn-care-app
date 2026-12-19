import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { money, today } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { JOB_SELECT, STATUS_LABEL, type JobRow } from '../lib/types'
import { useCompanyLookups } from '../lib/useCompanyData'
import CrewToday from './CrewToday'

export default function Home() {
  const { active } = useAuth()
  return active?.role === 'owner' ? <OwnerHome /> : <CrewToday />
}

function useTodayJobs() {
  const { active } = useAuth()
  const [jobs, setJobs] = useState<JobRow[]>([])
  const load = useCallback(async () => {
    if (!active) return
    const q = supabase
      .from('jobs')
      .select(JOB_SELECT)
      .eq('company_id', active.company_id)
      .eq('scheduled_date', today())
      .neq('status', 'canceled')
      .order('route_order')
      .order('created_at')
    const { data } = await q
    setJobs((data as JobRow[]) ?? [])
  }, [active])
  useEffect(() => {
    void load()
  }, [load])
  return { jobs, reload: load }
}

function OwnerHome() {
  const { active } = useAuth()
  const { jobs } = useTodayJobs()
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
