import { Fragment, useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { PortalBillingDue } from '../components/BillingSummary'
import Icon from '../components/Icon'
import JobPhotos from '../components/JobPhotos'
import { useAuth } from '../lib/auth'
import { useCompany } from '../lib/company'
import { formatDay, today } from '../lib/dates'
import { REQUEST_LABEL, type RequestKind, type ServiceRequest } from '../lib/requests'
import { supabase } from '../lib/supabase'
import { homeSections } from '../lib/settings'
import type { Service } from '../lib/types'

interface PortalJob {
  id: string
  scheduled_date: string
  status: 'scheduled' | 'in_progress' | 'done' | 'skipped' | 'canceled'
  completed_at: string | null
  property_id: string
  services: { name: string } | null
  properties: { address: string } | null
}
interface PortalMessage { id: string; direction: 'in' | 'out'; channel: string; subject: string; body: string; created_at: string }
interface PortalProperty { id: string; address: string }

/** Data every portal page needs: the signed-in client's company, client id, visits. */
function usePortal() {
  const { active } = useAuth()
  const companyId = active!.company_id
  const clientId = active!.client_id!
  const [jobs, setJobs] = useState<PortalJob[] | null>(null)
  const [properties, setProperties] = useState<PortalProperty[]>([])

  const load = useCallback(async () => {
    const [j, p] = await Promise.all([
      supabase.from('jobs').select('id, scheduled_date, status, completed_at, property_id, services(name), properties(address)')
        .eq('company_id', companyId).neq('status', 'canceled').order('scheduled_date'),
      supabase.from('properties').select('id, address').eq('client_id', clientId).order('created_at'),
    ])
    setJobs((j.data as unknown as PortalJob[]) ?? [])
    setProperties((p.data as PortalProperty[]) ?? [])
  }, [companyId, clientId])

  useEffect(() => {
    void load()
  }, [load])

  const upcoming = (jobs ?? []).filter((j) => j.scheduled_date >= today() && j.status !== 'done' && j.status !== 'skipped')
  const past = (jobs ?? []).filter((j) => j.status === 'done').reverse()
  return { companyId, clientId, jobs, upcoming, past, properties, companyName: active?.companies?.name ?? '' }
}

export function PortalHome() {
  const { active } = useAuth()
  const { can, settings } = useCompany()
  const { upcoming, past, jobs, companyName } = usePortal()
  const next = upcoming[0]
  const last = past[0]
  const firstName = active?.full_name.split(' ')[0]

  // The owner decides which of these show, and in what order.
  const sections: Record<string, ReactNode> = {
    billing: can('portal_billing') && <PortalBillingDue />,
    next: (
      <section className="hero">
        {jobs === null ? <span className="label">Loading…</span> : next ? (
          <div>
            <span className="label">{next.status === 'in_progress' ? 'The crew is at your place now' : 'Your next visit'}</span>
            <span className="figure words">{next.scheduled_date === today() ? 'Today' : formatDay(next.scheduled_date, { weekday: 'long', month: 'short', day: 'numeric' })}</span>
            <span className="label" style={{ marginTop: '0.4rem' }}>{next.services?.name} at {next.properties?.address}</span>
          </div>
        ) : <span className="figure words">No visits booked</span>}
        <div className="hero-actions">
          {can('portal_requests') && (next
            ? <Link className="pill" to={`/request?kind=reschedule&job=${next.id}`}><span className="disc"><Icon name="calendar" size={14} strokeWidth={2.25} /></span> Reschedule</Link>
            : <Link className="pill" to="/request"><span className="disc"><Icon name="plus" size={16} strokeWidth={2.5} /></span> Request</Link>)}
          {can('portal_messages') && <Link className="pill" to="/messages"><span className="disc"><Icon name="message" size={14} strokeWidth={2.25} /></span> Message us</Link>}
        </div>
      </section>
    ),
    last: last && (
        <section className="card form">
          <div className="row spread"><h2>Last visit</h2><span className="badge status-done">Done</span></div>
          <p className="muted small">{last.services?.name} on {formatDay(last.scheduled_date, { weekday: 'long', month: 'short', day: 'numeric' })}, {last.properties?.address}</p>
          {can('portal_photos') && <JobPhotos jobId={last.id} />}
        </section>
      ),
    upcoming: upcoming.length > 1 && (
        <section className="card">
          <div className="row spread"><h2>Coming up</h2><Link to="/visits" className="small">All visits</Link></div>
          <ul className="list">
            {upcoming.slice(1, 5).map((j) => (
              <li key={j.id}><span><strong>{formatDay(j.scheduled_date)}</strong> {j.services?.name}</span><span className="muted small">{j.properties?.address}</span></li>
            ))}
          </ul>
        </section>
      ),
  }

  return (
    <div className="page">
      <div className="page-head desk-only">
        <div><p className="eyebrow">{companyName}</p><h1>Hi{firstName ? `, ${firstName}` : ''}</h1></div>
      </div>
      {homeSections(settings, 'portal').map((id) => <Fragment key={id}>{sections[id]}</Fragment>)}
    </div>
  )
}

export function PortalVisits() {
  const { can, statusLabel } = useCompany()
  const { upcoming, past, jobs } = usePortal()
  const navigate = useNavigate()
  const [open, setOpen] = useState<string | null>(null)

  return (
    <div className="page">
      <div className="page-head"><div><p className="eyebrow">Your schedule</p><h1>Visits</h1></div></div>
      <section className="card">
        <h2>Upcoming</h2>
        {jobs !== null && upcoming.length === 0 ? <p className="muted small" style={{ marginTop: '0.5rem' }}>Nothing scheduled.</p> : (
          <ul className="list">
            {upcoming.map((j) => (
              <li key={j.id}>
                <span>
                  {formatDay(j.scheduled_date, { weekday: 'long', month: 'short', day: 'numeric' })} · <strong>{j.services?.name}</strong>
                  <span className="muted small"> · {j.properties?.address}</span>
                  {j.status === 'in_progress' && <span className="badge status-in_progress">On site now</span>}
                </span>
                {can('portal_requests') && <button className="link" onClick={() => navigate(`/request?kind=reschedule&job=${j.id}`)}>Change</button>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card">
        <h2>Completed</h2>
        {past.length === 0 ? <p className="muted small" style={{ marginTop: '0.5rem' }}>No completed visits yet.</p> : (
          <ul className="list">
            {past.map((j) => (
              <li key={j.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' }}>
                <button className="link" style={{ justifyContent: 'space-between', width: '100%', color: 'var(--text)' }} onClick={() => setOpen(open === j.id ? null : j.id)} aria-expanded={open === j.id}>
                  <span>{formatDay(j.scheduled_date)} · <strong>{j.services?.name}</strong></span>
                  <span className="badge status-done">{statusLabel(j.status)}</span>
                </button>
                {open === j.id && can('portal_photos') && <JobPhotos jobId={j.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

export function PortalMessages() {
  const { session } = useAuth()
  const { companyId, clientId, companyName } = usePortal()
  const [messages, setMessages] = useState<PortalMessage[]>([])
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('messages').select('id, direction, channel, subject, body, created_at')
      .eq('client_id', clientId).order('created_at').limit(200)
    setMessages((data as PortalMessage[]) ?? [])
  }, [clientId])

  useEffect(() => {
    void load()
  }, [load])

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!draft.trim()) return
    setError(null)
    const { error } = await supabase.from('messages').insert({
      company_id: companyId, client_id: clientId, kind: 'custom', channel: 'portal', direction: 'in',
      to_address: 'office', body: draft.trim(), status: 'sent', created_by: session!.user.id, sent_at: new Date().toISOString(),
    })
    if (error) return setError(error.message)
    setDraft('')
    void load()
  }

  return (
    <div className="page">
      <div className="page-head"><div><p className="eyebrow">{companyName}</p><h1>Messages</h1></div></div>
      <section className="card chat">
        {messages.length === 0 && <p className="muted small">Send us a question and we’ll reply here.</p>}
        {messages.map((m) => (
          <div key={m.id} className={`bubble ${m.direction === 'in' ? 'mine' : ''}`}>
            {m.subject && <strong className="small">{m.subject}</strong>}
            <span style={{ whiteSpace: 'pre-line' }}>{m.body}</span>
            <span className="time">{new Date(m.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
          </div>
        ))}
      </section>
      <form className="row" onSubmit={send}>
        <input placeholder="Write a message…" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Message" />
        <button disabled={!draft.trim()}><Icon name="send" size={18} /> Send</button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  )
}

export function PortalRequest() {
  const { session } = useAuth()
  const { companyId, clientId, properties, upcoming } = usePortal()
  const [params] = useSearchParams()
  const [kind, setKind] = useState<RequestKind>((params.get('kind') as RequestKind) || 'new_service')
  const [form, setForm] = useState({ property_id: '', job_id: params.get('job') ?? '', service_id: '', preferred_date: '', details: '' })
  const [services, setServices] = useState<Service[]>([])
  const [mine, setMine] = useState<ServiceRequest[]>([])
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadMine = useCallback(async () => {
    const [s, r] = await Promise.all([
      supabase.from('services').select('*').eq('company_id', companyId).eq('active', true).eq('client_visible', true).order('sort_order').order('name'),
      supabase.from('service_requests').select('*').eq('client_id', clientId).order('created_at', { ascending: false }).limit(10),
    ])
    setServices((s.data as Service[]) ?? [])
    setMine((r.data as ServiceRequest[]) ?? [])
  }, [companyId, clientId])

  useEffect(() => {
    void loadMine()
  }, [loadMine])

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })
  const about = services.find((s) => s.id === form.service_id)?.description
  const needsVisit = kind === 'reschedule' || kind === 'skip'

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const job = upcoming.find((j) => j.id === form.job_id)
    const { error } = await supabase.from('service_requests').insert({
      company_id: companyId, client_id: clientId, kind,
      property_id: job?.property_id ?? (form.property_id || properties[0]?.id || null),
      job_id: needsVisit ? form.job_id || null : null,
      service_id: kind === 'new_service' ? form.service_id || null : null,
      preferred_date: form.preferred_date || null,
      details: form.details.trim(),
      created_by: session!.user.id,
    })
    if (error) return setError(error.message)
    setSent(true)
    setForm({ property_id: '', job_id: '', service_id: '', preferred_date: '', details: '' })
    void loadMine()
  }

  return (
    <div className="page">
      <div className="page-head"><div><p className="eyebrow">We’ll get back to you shortly</p><h1>Make a request</h1></div></div>
      {sent && <p className="notice">Request sent. The office will confirm with you.</p>}
      <form className="card form" onSubmit={submit}>
        <div className="tabs">
          {(['new_service', 'reschedule', 'skip', 'other'] as RequestKind[]).map((k) => (
            <button type="button" key={k} className={kind === k ? 'active' : ''} onClick={() => { setKind(k); setSent(false) }}>
              {k === 'new_service' ? 'New service' : k === 'reschedule' ? 'Reschedule' : k === 'skip' ? 'Skip' : 'Other'}
            </button>
          ))}
        </div>
        {kind === 'new_service' && (
          <label>Service
            <select value={form.service_id} onChange={set('service_id')} required>
              <option value="">Choose a service</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            {about && <span className="muted small">{about}</span>}
          </label>
        )}
        {needsVisit && (
          <label>Which visit
            <select value={form.job_id} onChange={set('job_id')} required>
              <option value="">Choose a visit</option>
              {upcoming.map((j) => <option key={j.id} value={j.id}>{formatDay(j.scheduled_date)} · {j.services?.name}</option>)}
            </select>
          </label>
        )}
        {!needsVisit && properties.length > 1 && (
          <label>Property
            <select value={form.property_id} onChange={set('property_id')}>
              {properties.map((p) => <option key={p.id} value={p.id}>{p.address}</option>)}
            </select>
          </label>
        )}
        {kind !== 'skip' && <label>Preferred date (optional)<input type="date" min={today()} value={form.preferred_date} onChange={set('preferred_date')} /></label>}
        <label>Details<textarea rows={3} value={form.details} onChange={set('details')} placeholder="Anything we should know" required={kind === 'other'} /></label>
        {error && <p className="error">{error}</p>}
        <button className="big accent"><Icon name="send" size={18} /> Send request</button>
      </form>

      {mine.length > 0 && (
        <section className="card">
          <h2>Your requests</h2>
          <ul className="list">
            {mine.map((r) => (
              <li key={r.id}>
                <span>{REQUEST_LABEL[r.kind]}<span className="muted small"> · {new Date(r.created_at).toLocaleDateString()}</span></span>
                <span className={`badge ${r.status === 'done' ? 'status-done' : r.status === 'declined' ? 'status-canceled' : ''}`}>{r.status === 'open' ? 'Waiting' : r.status === 'done' ? 'Handled' : 'Declined'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
