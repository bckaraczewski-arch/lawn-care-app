import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import Trend from '../components/Trend'
import { useAuth } from '../lib/auth'
import { addDays, formatDay, money, today } from '../lib/dates'
import { initials } from '../lib/names'
import { supabase } from '../lib/supabase'
import { JOB_SELECT, STATUS_LABEL, type JobRow } from '../lib/types'
import { useCompanyLookups } from '../lib/useCompanyData'
import { useCountUp } from '../lib/useCountUp'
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

interface DoneJob { scheduled_date: string; price: number; crew_user_id: string | null }
type Filter = 'todo' | 'done' | 'all'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

const isOver = (j: JobRow) => j.status === 'done' || j.status === 'skipped'
const sum = (rows: { price: number }[]) => rows.reduce((s, j) => s + Number(j.price), 0)

function OwnerHome() {
  const { active } = useAuth()
  const companyId = active!.company_id
  const { members, memberName } = useCompanyLookups()
  const [jobs, setJobs] = useState<JobRow[]>([])
  const [recent, setRecent] = useState<DoneJob[]>([])
  const [filter, setFilter] = useState<Filter>('all')
  const now = today()

  const load = useCallback(async () => {
    const [t, r] = await Promise.all([
      supabase.from('jobs').select(JOB_SELECT).eq('company_id', companyId).eq('scheduled_date', now)
        .neq('status', 'canceled').order('route_order').order('created_at'),
      supabase.from('jobs').select('scheduled_date, price, crew_user_id').eq('company_id', companyId)
        .gte('scheduled_date', addDays(now, -13)).lte('scheduled_date', now).eq('status', 'done'),
    ])
    setJobs((t.data as JobRow[]) ?? [])
    setRecent((r.data as DoneJob[]) ?? [])
  }, [companyId, now])

  useEffect(() => {
    void load()
  }, [load])

  // The last 7 days against the 7 before, so the number means the same thing on a Monday as on a Friday.
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(now, i - 6)), [now])
  const thisWeek = recent.filter((j) => j.scheduled_date >= days[0])
  const earned = sum(thisWeek)
  const before = sum(recent) - earned
  const change = earned - before
  const shownEarned = useCountUp(earned)
  const perDay = (rows: DoneJob[], value: (day: DoneJob[]) => number) => days.map((d) => ({
    label: formatDay(d, { weekday: 'short', month: 'short', day: 'numeric' }),
    short: formatDay(d, { weekday: 'short' }).slice(0, 2),
    value: value(rows.filter((j) => j.scheduled_date === d)),
  }))

  const over = jobs.filter(isOver)
  const doneToday = jobs.filter((j) => j.status === 'done')
  const listed = filter === 'all' ? jobs : filter === 'done' ? over : jobs.filter((j) => !isOver(j))

  // Every crew member, plus anyone else (or no one) with a job today.
  const crews = [...new Set([...jobs.map((j) => j.crew_user_id), ...members.filter((m) => m.role === 'crew').map((m) => m.user_id)])]
    .map((id) => {
      const mine = jobs.filter((j) => j.crew_user_id === id)
      return { id, total: mine.length, over: mine.filter(isOver).length, week: thisWeek.filter((j) => j.crew_user_id === id) }
    })

  const firstName = active?.full_name.split(' ')[0]

  return (
    <div className="page">
      <div className="page-head desk-only">
        <div>
          <p className="eyebrow">{formatDay(now, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1>{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
        </div>
      </div>

      <section className="hero">
        <div className="hero-top">
          <div>
            <span className="label">Earned in the last 7 days</span>
            <span className="figure">{money(shownEarned)}</span>
          </div>
          {(earned > 0 || before > 0) && (
            <span className={`delta ${change < 0 ? 'down' : 'up'}`}>
              {change < 0 ? '−' : '+'}{money(Math.abs(change))}
              <small>vs. the 7 days before</small>
            </span>
          )}
        </div>
        <Trend title="Earned per day" points={perDay(thisWeek, sum)} format={money} />
        <div className="hero-actions">
          <Link to="/schedule?new=1" className="pill"><span className="disc"><Icon name="plus" size={16} strokeWidth={2.5} /></span> New job</Link>
          <Link to="/schedule" className="pill"><span className="disc"><Icon name="calendar" size={14} strokeWidth={2.25} /></span> Schedule</Link>
        </div>
      </section>

      <div className="stats">
        <div className="card stat"><span className="label">Earned today</span><span className="big">{money(sum(doneToday))}</span></div>
        <div className="card stat"><span className="label">Jobs done today</span><span className="big">{doneToday.length} of {jobs.length}</span></div>
      </div>

      <div className="section-head"><h2>Crews</h2><Link to="/team">View team <Icon name="chevronRight" size={16} /></Link></div>
      <div className="strip">
        <Link to="/team" className="add-card" aria-label="Invite crew"><Icon name="plus" /></Link>
        {crews.map((c) => (
          <section key={c.id ?? 'none'} className="card crew-card">
            <div className="top"><span className="avatar">{c.id ? initials(memberName(c.id)) : '?'}</span><strong>{memberName(c.id)}</strong></div>
            <Trend mini title="Jobs finished per day" height={34} points={perDay(c.week, (d) => d.length)} format={String} />
            <div>
              <span className="n">{c.total ? `${c.over} of ${c.total}` : 'Free today'}</span>
              <span className="muted small">{c.total ? 'stops done today' : 'no stops booked'}</span>
            </div>
          </section>
        ))}
      </div>

      <div className="section-head"><h2>Today’s jobs</h2><Link to="/schedule">Full schedule <Icon name="chevronRight" size={16} /></Link></div>
      <div className="line-tabs" role="group" aria-label="Filter today’s jobs">
        {([['all', 'All', jobs.length], ['todo', 'To do', jobs.length - over.length], ['done', 'Finished', over.length]] as const).map(([key, label, n]) => (
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} <span>{n}</span></button>
        ))}
      </div>
      {listed.length === 0 ? (
        <p className="muted">{jobs.length === 0 ? 'Nothing scheduled today.' : filter === 'done' ? 'Nothing finished yet.' : 'Everything is finished.'}</p>
      ) : (
        <ul className="rows">
          {listed.map((j) => (
            <li key={j.id}>
              <Link className="item" to={`/clients/${j.properties?.clients?.id}`}>
                <span className="avatar">{initials(j.properties?.clients?.name ?? '')}</span>
                <span className="main">
                  <strong>{j.properties?.clients?.name}</strong>
                  <span className="muted small">{j.services?.name}, {memberName(j.crew_user_id)}</span>
                </span>
                <span className="side">{money(j.price)}<span className={`st status-${j.status}`}>{STATUS_LABEL[j.status]}</span></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
