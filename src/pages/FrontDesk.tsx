import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import JobDialog from '../components/JobDialog'
import { useCompany } from '../lib/company'
import { addDays, formatDay, today } from '../lib/dates'
import { initials } from '../lib/names'
import { REQUEST_LABEL, type ServiceRequest } from '../lib/requests'
import { byRoute } from '../lib/route'
import { supabase } from '../lib/supabase'
import { homeSections } from '../lib/settings'
import { JOB_SELECT, type JobRow } from '../lib/types'
import { useCompanyLookups } from '../lib/useCompanyData'

type RequestRow = ServiceRequest & { clients: { name: string; phone: string | null } | null }
interface InMessage { id: string; client_id: string; body: string; created_at: string; clients: { name: string } | null }

/** Receptionist home: today's visits, what needs a call, open requests. No revenue. */
export default function FrontDesk() {
  const navigate = useNavigate()
  const { companyId, can, statusLabel, settings, readsRequests, readsMessages } = useCompany()
  const canBook = can('manage_schedule')
  const { services, members, teams, assigneeName } = useCompanyLookups()
  const [jobs, setJobs] = useState<JobRow[]>([])
  const [unassigned, setUnassigned] = useState<JobRow[]>([])
  const [requests, setRequests] = useState<RequestRow[]>([])
  const [inbox, setInbox] = useState<InMessage[]>([])
  const [dialog, setDialog] = useState<JobRow | null>(null)

  const load = useCallback(async () => {
    const [t, u, r, m] = await Promise.all([
      supabase.from('jobs').select(JOB_SELECT).eq('company_id', companyId).eq('scheduled_date', today()).neq('status', 'canceled'),
      supabase.from('jobs').select(JOB_SELECT).eq('company_id', companyId).is('crew_user_id', null).is('team_id', null).eq('status', 'scheduled')
        .gte('scheduled_date', today()).lte('scheduled_date', addDays(today(), 6)).order('scheduled_date'),
      supabase.from('service_requests').select('*, clients(name, phone)').eq('company_id', companyId).eq('status', 'open').order('created_at', { ascending: false }),
      supabase.from('messages').select('id, client_id, body, created_at, clients(name)').eq('company_id', companyId).eq('direction', 'in').is('read_at', null)
        .order('created_at', { ascending: false }).limit(10),
    ])
    setJobs(((t.data as JobRow[]) ?? []).sort(byRoute))
    setUnassigned((u.data as JobRow[]) ?? [])
    setRequests((r.data as RequestRow[]) ?? [])
    setInbox((m.data as unknown as InMessage[]) ?? [])
  }, [companyId])

  useEffect(() => {
    void load()
  }, [load])

  const shownRequests = readsRequests ? requests : []
  const shownInbox = readsMessages ? inbox : []
  const done = jobs.filter((j) => j.status === 'done').length

  // The owner decides which of these show, and in what order.
  const sections: Record<string, ReactNode> = {
    stats: (
      <div className="stats four">
        <div className="card stat"><span className="label">Visits today</span><span className="big">{jobs.length}</span><span className="muted small">{done} done</span></div>
        <div className="card stat"><span className="label">Need a crew</span><span className="big">{unassigned.length}</span><span className="muted small">next 7 days</span></div>
        {readsRequests && <div className="card stat"><span className="label">Open requests</span><span className="big">{requests.length}</span><span className="muted small">from clients</span></div>}
        {readsMessages && <div className="card stat"><span className="label">New messages</span><span className="big">{inbox.length}</span><span className="muted small">in the portal</span></div>}
      </div>
    ),
    inbox: (readsRequests || readsMessages) && (
        <section className="card">
          <div className="row spread"><h2>Requests and messages</h2><Link to="/requests" className="small">Open inbox</Link></div>
          {shownRequests.length + shownInbox.length === 0 ? <p className="muted small" style={{ marginTop: '0.5rem' }}>All caught up.</p> : (
            <ul className="list">
              {shownRequests.slice(0, 5).map((r) => (
                <li key={r.id}>
                  <span><strong>{r.clients?.name}</strong> · {REQUEST_LABEL[r.kind]}<span className="muted small"> · {r.details || 'No details'}</span></span>
                  <Link className="pill" to="/requests">Handle</Link>
                </li>
              ))}
              {shownInbox.slice(0, 5).map((m) => (
                <li key={m.id}>
                  <span><strong>{m.clients?.name}</strong><span className="muted small"> · “{m.body}”</span></span>
                  <Link className="pill" to={`/clients/${m.client_id}`}>Reply</Link>
                </li>
              ))}
            </ul>
          )}
        </section>
    ),
    unassigned: (
        <section className="card">
          <h2>Jobs without a crew</h2>
          {unassigned.length === 0 ? <p className="muted small" style={{ marginTop: '0.5rem' }}>Every job this week has a crew.</p> : (
            <ul className="list">
              {unassigned.slice(0, 8).map((j) => (
                <li key={j.id}>
                  <span>{formatDay(j.scheduled_date)} <strong>{j.properties?.clients?.name}</strong><span className="muted small"> · {j.services?.name}</span></span>
                  {canBook && <button className="link" onClick={() => setDialog(j)}>Assign</button>}
                </li>
              ))}
            </ul>
          )}
        </section>
    ),
    jobs: (
      <>
      <div className="section-head"><h2>Today’s visits</h2><Link to="/schedule">Full schedule <Icon name="chevronRight" size={16} /></Link></div>
      {jobs.length === 0 ? <p className="muted">Nothing scheduled today.</p> : (
        <ul className="rows">
          {jobs.map((j) => (
            <li key={j.id} className="item">
              <span className="avatar">{initials(j.properties?.clients?.name ?? '')}</span>
              <span className="main">
                <strong>{j.properties?.clients?.name}</strong>
                <span className="muted small">{j.services?.name}, {j.properties?.address}</span>
                <span className="small"><span className={`st status-${j.status}`}>{statusLabel(j.status)}</span>, {assigneeName(j)}</span>
              </span>
              {j.properties?.clients?.phone && <a className="pill" href={`tel:${j.properties.clients.phone}`} aria-label={`Call ${j.properties.clients.name}`}><Icon name="phone" size={18} /></a>}
            </li>
          ))}
        </ul>
      )}
      </>
    ),
  }
  const shown = homeSections(settings, 'desk')
  // The two lists sit side by side on wide screens when they are next to each other.
  const pair = Math.abs(shown.indexOf('inbox') - shown.indexOf('unassigned')) === 1 && shown.includes('inbox') && shown.includes('unassigned')
  const isPair = (id: string) => pair && (id === 'inbox' || id === 'unassigned')

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">{formatDay(today(), { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1>Front desk</h1>
        </div>
        <div className="row">
          {can('manage_clients') && <button className="secondary" onClick={() => navigate('/clients?add=1')}><Icon name="plus" size={18} /> Client</button>}
          {canBook && <button className="accent desk-only" onClick={() => navigate('/schedule?new=1')}><Icon name="plus" size={18} strokeWidth={2.25} /> Book job</button>}
        </div>
      </div>

      {shown.map((id, i) => !isPair(id) ? <Fragment key={id}>{sections[id]}</Fragment>
        : isPair(shown[i + 1]) && <div key={id} className="dash-grid">{sections[id]}{sections[shown[i + 1]]}</div>)}

      {dialog && (
        <JobDialog job={dialog} services={services} members={members} teams={teams} onClose={(changed) => { setDialog(null); if (changed) void load() }} />
      )}
    </div>
  )
}
