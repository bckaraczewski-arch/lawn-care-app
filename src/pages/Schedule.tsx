import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import JobDialog from '../components/JobDialog'
import { AssigneeOptions, assigneeKey, parseAssignee } from '../components/AssigneeSelect'
import { useCompany } from '../lib/company'
import { addDays, formatDay, money, today, weekStart } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { JOB_SELECT, type JobRow } from '../lib/types'
import { useCompanyLookups } from '../lib/useCompanyData'

export default function Schedule() {
  const { companyId, can, showMoney, menuLabel, statusLabel, weekStart: firstDay } = useCompany()
  const canBook = can('manage_schedule')
  const { services, members, teams, assigneeName } = useCompanyLookups()
  const [start, setStart] = useState(() => weekStart(today(), firstDay))
  const [crew, setCrew] = useState<string>('all')
  const [jobs, setJobs] = useState<JobRow[]>([])
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [picked, setDialog] = useState<{ job?: JobRow; date?: string } | null>(null)
  // The orange tab bar button links here with ?new=1, including while this page is already open.
  const dialog = picked ?? (canBook && params.get('new') === '1' ? { date: today() } : null)
  const end = addDays(start, 6)
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(start, i)), [start])

  const load = useCallback(async () => {
    // Make sure recurring visits exist for the week being viewed (and the next 8 weeks).
    const through = end > addDays(today(), 56) ? end : addDays(today(), 56)
    if (canBook && end >= today()) await supabase.rpc('generate_jobs', { cid: companyId, through_date: through })
    const { data } = await supabase
      .from('jobs')
      .select(JOB_SELECT)
      .eq('company_id', companyId)
      .gte('scheduled_date', start)
      .lte('scheduled_date', end)
      .neq('status', 'canceled')
      .order('route_order')
      .order('created_at')
    setJobs((data as JobRow[]) ?? [])
  }, [companyId, start, end, canBook])

  useEffect(() => {
    void load()
  }, [load])

  const visible = jobs.filter((j) => crew === 'all' || (crew === 'none' ? !assigneeKey(j) : assigneeKey(j) === crew))
  const weekTotal = visible.reduce((sum, j) => sum + Number(j.price), 0)

  return (
    <div className="page wide">
      <div className="page-head">
        <div>
          <p className="eyebrow">{visible.length} {visible.length === 1 ? 'job' : 'jobs'} this week{showMoney && `, ${money(weekTotal)}`}</p>
          <h1>{menuLabel('schedule')}</h1>
        </div>
        {canBook && <button className="accent desk-only" onClick={() => setDialog({ date: today() })}><Icon name="plus" size={18} strokeWidth={2.25} /> New job</button>}
      </div>
      <div className="row">
        <button className="secondary icon-btn" onClick={() => setStart(addDays(start, -7))} aria-label="Previous week"><Icon name="chevronLeft" /></button>
        <button className="secondary" onClick={() => setStart(weekStart(today(), firstDay))}>This week</button>
        <button className="secondary icon-btn" onClick={() => setStart(addDays(start, 7))} aria-label="Next week"><Icon name="chevronRight" /></button>
        <strong>{formatDay(start, { month: 'short', day: 'numeric' })} to {formatDay(end, { month: 'short', day: 'numeric' })}</strong>
        <select className="push" value={crew} onChange={(e) => setCrew(e.target.value)} aria-label="Crew filter">
          <option value="all">All crew</option>
          <option value="none">Unassigned</option>
          <AssigneeOptions members={members} teams={teams} />
        </select>
      </div>

      <div className="week">
        {days.map((d) => {
          const dayJobs = visible.filter((j) => j.scheduled_date === d)
          return (
            <section key={d} className={`day ${d === today() ? 'is-today' : ''}`}>
              <header>
                <strong>{formatDay(d, { weekday: 'short', day: 'numeric' })}</strong>
                <span className="muted small">{dayJobs.length || ''}</span>
              </header>
              {dayJobs.map((j) => (
                <button key={j.id} className={`jobcard status-${j.status}`} style={j.services?.color ? { borderLeft: `4px solid ${j.services.color}` } : undefined}
                  onClick={() => canBook ? setDialog({ job: j }) : can('view_clients') && navigate(`/clients/${j.properties?.clients?.id}`)}>
                  <strong>{j.properties?.clients?.name}</strong>
                  <span>{j.services?.name}</span>
                  <span className="muted small">{j.properties?.address}</span>
                  <span className="small">{assigneeName(j)}{j.status !== 'scheduled' && ` · ${statusLabel(j.status)}`}</span>
                </button>
              ))}
              {canBook && <button className="link small" onClick={() => setDialog({ date: d })}><Icon name="plus" size={14} /> Add</button>}
            </section>
          )
        })}
      </div>
      {canBook && jobs.length === 0 && (
        <p className="muted small">No jobs this week. Add recurring services from a <Link to="/clients">client's page</Link>.</p>
      )}

      {dialog && (
        <JobDialog
          job={dialog.job}
          defaults={{ scheduled_date: dialog.date, assignee: parseAssignee(crew) }}
          services={services}
          members={members}
          teams={teams}
          onClose={(changed) => {
            setDialog(null)
            if (params.has('new')) setParams({}, { replace: true })
            if (changed) void load()
          }}
        />
      )}
    </div>
  )
}
