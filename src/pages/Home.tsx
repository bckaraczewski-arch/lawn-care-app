import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import Trend from '../components/Trend'
import BillingSummary from '../components/BillingSummary'
import StopsMap from '../components/StopsMap'
import { useAuth } from '../lib/auth'
import { useCompany } from '../lib/company'
import { addDays, formatDay, money, today } from '../lib/dates'
import { initials } from '../lib/names'
import { byRoute } from '../lib/route'
import { supabase } from '../lib/supabase'
import { textOn } from '../lib/theme'
import { homeSections } from '../lib/settings'
import { JOB_SELECT, type Assignee, type JobRow } from '../lib/types'
import { useCompanyLookups } from '../lib/useCompanyData'
import { useCountUp } from '../lib/useCountUp'
import { assigneeKey, parseAssignee } from '../components/AssigneeSelect'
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

interface DoneJob extends Assignee { scheduled_date: string; price: number }
type Filter = 'todo' | 'done' | 'all'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

const isOver = (j: JobRow) => j.status === 'done' || j.status === 'skipped'
const sum = (rows: { price: number }[]) => rows.reduce((s, j) => s + Number(j.price), 0)

function OwnerHome() {
  const { active } = useAuth()
  const { companyId, can, feature, showMoney, settings, statusLabel } = useCompany()
  const { members, teams, assigneeName } = useCompanyLookups()
  const [jobs, setJobs] = useState<JobRow[]>([])
  const [recent, setRecent] = useState<DoneJob[]>([])
  const [filter, setFilter] = useState<Filter>('all')
  const now = today()

  const load = useCallback(async () => {
    const [t, r] = await Promise.all([
      supabase.from('jobs').select(JOB_SELECT).eq('company_id', companyId).eq('scheduled_date', now).neq('status', 'canceled'),
      supabase.from('jobs').select('scheduled_date, price, crew_user_id, team_id').eq('company_id', companyId)
        .gte('scheduled_date', addDays(now, -13)).lte('scheduled_date', now).eq('status', 'done'),
    ])
    setJobs(((t.data as JobRow[]) ?? []).sort(byRoute))
    setRecent((r.data as DoneJob[]) ?? [])
  }, [companyId, now])

  useEffect(() => {
    void load()
  }, [load])

  // The last 7 days against the 7 before, so the number means the same thing on a Monday as on a Friday.
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(now, i - 6)), [now])
  const thisWeek = recent.filter((j) => j.scheduled_date >= days[0])
  // Without prices, the same card counts finished jobs instead of dollars.
  const total = showMoney ? sum : (rows: { price: number }[]) => rows.length
  const show = showMoney ? money : (n: number) => String(Math.round(n))
  const earned = total(thisWeek)
  const before = total(recent) - earned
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

  // Every team, every crew member who isn't in one, plus anyone else (or no one) with a job today.
  const shownTeams = feature('teams') ? teams : []
  const inTeam = new Set(shownTeams.flatMap((t) => t.team_members.map((m) => m.user_id)))
  const crews = [...new Set([
    ...jobs.map(assigneeKey),
    ...shownTeams.map((t) => `t:${t.id}`),
    ...members.filter((m) => m.role === 'crew' && !inTeam.has(m.user_id)).map((m) => `u:${m.user_id}`),
  ])].map((id) => {
    const mine = jobs.filter((j) => assigneeKey(j) === id)
    const who = parseAssignee(id)
    return {
      id, name: assigneeName(who), color: shownTeams.find((t) => t.id === who.team_id)?.color,
      total: mine.length, over: mine.filter(isOver).length, week: thisWeek.filter((j) => assigneeKey(j) === id),
    }
  })

  const firstName = active?.full_name.split(' ')[0]

  // The owner decides which of these show, and in what order.
  const sections: Record<string, ReactNode> = {
    hero: (
      <section className="hero">
        <div className="hero-top">
          <div>
            <span className="label">{showMoney ? 'Earned in the last 7 days' : 'Jobs finished in the last 7 days'}</span>
            <span className="figure">{show(shownEarned)}</span>
          </div>
          {(earned > 0 || before > 0) && (
            <span className={`delta ${change < 0 ? 'down' : 'up'}`}>
              {change < 0 ? '−' : '+'}{show(Math.abs(change))}
              <small>vs. the 7 days before</small>
            </span>
          )}
        </div>
        <Trend title={showMoney ? 'Earned per day' : 'Jobs finished per day'} points={perDay(thisWeek, total)} format={show} />
        <div className="hero-actions">
          {can('manage_schedule') && <Link to="/schedule?new=1" className="pill"><span className="disc"><Icon name="plus" size={16} strokeWidth={2.5} /></span> New job</Link>}
          <Link to="/schedule" className="pill"><span className="disc"><Icon name="calendar" size={14} strokeWidth={2.25} /></span> Schedule</Link>
        </div>
      </section>
    ),
    map: <StopsMap jobs={jobs} teams={shownTeams} assigneeName={assigneeName} />,
    stats: (
      <div className="stats">
        {showMoney
          ? <div className="card stat"><span className="label">Earned today</span><span className="big">{money(sum(doneToday))}</span></div>
          : <div className="card stat"><span className="label">Left today</span><span className="big">{jobs.length - over.length}</span></div>}
        <div className="card stat"><span className="label">Jobs done today</span><span className="big">{doneToday.length} of {jobs.length}</span></div>
      </div>
    ),
    billing: can('view_billing') && <BillingSummary />,
    crews: (
      <>
      <div className="section-head"><h2>Crews</h2>{can('view_team') && <Link to="/team">View team <Icon name="chevronRight" size={16} /></Link>}</div>
      <div className="strip">
        {(can('manage_teams') || can('invite_people')) && <Link to="/team" className="add-card" aria-label="Add crew or teams"><Icon name="plus" /></Link>}
        {crews.map((c) => (
          <section key={c.id || 'none'} className="card crew-card">
            <div className="top"><span className="avatar" style={c.color ? { background: c.color, color: textOn(c.color) } : undefined}>{c.id ? initials(c.name) : '?'}</span><strong>{c.name}</strong></div>
            <Trend mini title="Jobs finished per day" height={34} points={perDay(c.week, (d) => d.length)} format={String} />
            <div>
              <span className="n">{c.total ? `${c.over} of ${c.total}` : 'Free today'}</span>
              <span className="muted small">{c.total ? 'stops done today' : 'no stops booked'}</span>
            </div>
          </section>
        ))}
      </div>
      </>
    ),
    jobs: (
      <>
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
                  <span className="muted small">{j.services?.name}, {assigneeName(j)}</span>
                </span>
                <span className="side">{showMoney && money(j.price)}<span className={`st status-${j.status}`}>{statusLabel(j.status)}</span></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      </>
    ),
  }

  return (
    <div className="page">
      <div className="page-head desk-only">
        <div>
          <p className="eyebrow">{formatDay(now, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1>{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
        </div>
      </div>

      {homeSections(settings, 'office').map((id) => <Fragment key={id}>{sections[id]}</Fragment>)}
    </div>
  )
}
