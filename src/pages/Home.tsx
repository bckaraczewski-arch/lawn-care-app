import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import { useAuth } from '../lib/auth'
import { addDays, formatDay, money, today, weekStart } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { JOB_SELECT, STATUS_LABEL, type JobRow } from '../lib/types'
import { useCompanyLookups } from '../lib/useCompanyData'
import CrewToday from './CrewToday'
import FrontDesk from './FrontDesk'
import { PortalHome } from './Portal'

export default function Home() {
  const { active } = useAuth()
  switch (active?.role) {
    case 'owner':
    case 'secretary':
      return <OwnerHome />
    case 'receptionist':
      return <FrontDesk />
    case 'client':
      return <PortalHome />
    default:
      return <CrewToday />
  }
}

interface WeekJob { scheduled_date: string; price: number; status: string }

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

function OwnerHome() {
  const { active } = useAuth()
  const companyId = active!.company_id
  const { memberName } = useCompanyLookups()
  const [jobs, setJobs] = useState<JobRow[]>([])
  const [week, setWeek] = useState<WeekJob[]>([])
  const start = weekStart(today())

  const load = useCallback(async () => {
    const [t, w] = await Promise.all([
      supabase.from('jobs').select(JOB_SELECT).eq('company_id', companyId).eq('scheduled_date', today())
        .neq('status', 'canceled').order('route_order').order('created_at'),
      supabase.from('jobs').select('scheduled_date, price, status').eq('company_id', companyId)
        .gte('scheduled_date', start).lte('scheduled_date', addDays(start, 6)).eq('status', 'done'),
    ])
    setJobs((t.data as JobRow[]) ?? [])
    setWeek((w.data as WeekJob[]) ?? [])
  }, [companyId, start])

  useEffect(() => {
    void load()
  }, [load])

  const done = jobs.filter((j) => j.status === 'done')
  const revenueToday = done.reduce((s, j) => s + Number(j.price), 0)
  const crewsOut = new Set(jobs.filter((j) => j.crew_user_id).map((j) => j.crew_user_id)).size

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = addDays(start, i)
    return { d, total: week.filter((j) => j.scheduled_date === d).reduce((s, j) => s + Number(j.price), 0) }
  }), [start, week])
  const weekTotal = days.reduce((s, x) => s + x.total, 0)
  const maxDay = Math.max(1, ...days.map((x) => x.total))

  const crews = useMemo(() => {
    const by = new Map<string, { id: string | null; total: number; done: number }>()
    for (const j of jobs) {
      const key = j.crew_user_id ?? 'none'
      const c = by.get(key) ?? { id: j.crew_user_id, total: 0, done: 0 }
      c.total++
      if (j.status === 'done' || j.status === 'skipped') c.done++
      by.set(key, c)
    }
    return [...by.values()]
  }, [jobs])

  const firstName = active?.full_name.split(' ')[0]
  const initials = (n: string) => n.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase()

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">{formatDay(today(), { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1>{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
        </div>
        <Link to="/schedule" className="pill"><Icon name="calendar" size={18} /> Open schedule</Link>
      </div>

      <div className="stats">
        <div className="card stat"><span className="label">Earned today</span><span className="big">{money(revenueToday)}</span><span className="muted small">from completed jobs</span></div>
        <div className="card stat"><span className="label">Jobs done</span><span className="big">{done.length}/{jobs.length}</span><span className="muted small">{jobs.length - done.length} remaining</span></div>
        <div className="card stat"><span className="label">Crews out</span><span className="big">{crewsOut}</span><span className="muted small">with jobs today</span></div>
      </div>

      <div className="dash-grid">
        <section className="card">
          <div className="row spread"><h2>Earned this week</h2><span className="big" style={{ fontSize: '1.4rem', fontWeight: 300 }}>{money(weekTotal)}</span></div>
          <div className="bars" role="img" aria-label={`Completed job revenue by day this week, total ${money(weekTotal)}`}>
            {days.map((x) => (
              <div key={x.d} className={`bar ${x.d === today() ? 'today' : ''}`} title={`${formatDay(x.d)}: ${money(x.total)}`}>
                <div className="fill" style={{ height: `${(x.total / maxDay) * 100}%` }} />
                <span>{formatDay(x.d, { weekday: 'short' }).slice(0, 2)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <h2>Crews today</h2>
          {crews.length === 0 ? (
            <p className="muted small" style={{ marginTop: '0.5rem' }}>No jobs today. <Link to="/team">Invite crew</Link> and assign jobs from the schedule.</p>
          ) : (
            <div className="form" style={{ marginTop: '0.9rem' }}>
              {crews.map((c) => {
                const name = memberName(c.id)
                return (
                  <div key={c.id ?? 'none'} className="crew-row">
                    <span className="avatar">{c.id ? initials(name) : '?'}</span>
                    <div>
                      <div className="row spread small"><strong>{name}</strong><span className="muted">{c.done}/{c.total}</span></div>
                      <div className="progress"><div style={{ width: `${(c.done / c.total) * 100}%` }} /></div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      <section className="card">
        <div className="row spread"><h2>Today’s jobs</h2><Link to="/schedule" className="small">Full schedule</Link></div>
        {jobs.length === 0 ? <p className="muted small" style={{ marginTop: '0.5rem' }}>Nothing scheduled today.</p> : (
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
    </div>
  )
}
