import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import JobDialog from '../components/JobDialog'
import { useAuth } from '../lib/auth'
import { useCompany } from '../lib/company'
import { newDocLink } from '../lib/billing'
import { formatDay, today } from '../lib/dates'
import { REQUEST_LABEL, type RequestStatus, type ServiceRequest } from '../lib/requests'
import { supabase } from '../lib/supabase'
import { useCompanyLookups } from '../lib/useCompanyData'

type RequestRow = ServiceRequest & {
  clients: { name: string; phone: string | null } | null
  properties: { address: string } | null
  jobs: { scheduled_date: string } | null
  services: { name: string } | null
}
interface InMessage { id: string; client_id: string; body: string; created_at: string; read_at: string | null; clients: { name: string } | null }

/** Staff inbox: service requests and messages clients send from their portal. */
export default function Requests() {
  const { session } = useAuth()
  const { companyId, can, menuLabel, readsRequests: showRequests, readsMessages: showMessages } = useCompany()
  const { services, members, teams } = useCompanyLookups()
  const [tab, setTab] = useState<RequestStatus>('open')
  const [requests, setRequests] = useState<RequestRow[]>([])
  const [inbox, setInbox] = useState<InMessage[]>([])
  const [booking, setBooking] = useState<RequestRow | null>(null)

  const load = useCallback(async () => {
    const [r, m] = await Promise.all([
      supabase.from('service_requests')
        .select('*, clients(name, phone), properties(address), jobs(scheduled_date), services(name)')
        .eq('company_id', companyId).eq('status', tab).order('created_at', { ascending: false }).limit(100),
      supabase.from('messages').select('id, client_id, body, created_at, read_at, clients(name)')
        .eq('company_id', companyId).eq('direction', 'in').order('created_at', { ascending: false }).limit(30),
    ])
    setRequests((r.data as RequestRow[]) ?? [])
    setInbox((m.data as unknown as InMessage[]) ?? [])
  }, [companyId, tab])

  useEffect(() => {
    void load()
  }, [load])

  async function setStatus(r: RequestRow, status: RequestStatus) {
    await supabase.from('service_requests')
      .update({ status, handled_by: session!.user.id, handled_at: new Date().toISOString() }).eq('id', r.id)
    void load()
  }

  const unread = inbox.filter((m) => !m.read_at).length

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">From the client portal</p>
          <h1>{menuLabel('requests')}</h1>
        </div>
      </div>

      {showRequests && <>
      <div className="tabs" style={{ maxWidth: 420 }}>
        {(['open', 'done', 'declined'] as RequestStatus[]).map((t) => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'open' ? 'Open' : t === 'done' ? 'Handled' : 'Declined'}
          </button>
        ))}
      </div>

      {requests.length === 0 ? <p className="muted">No {tab === 'open' ? 'open' : tab === 'done' ? 'handled' : 'declined'} requests.</p> : requests.map((r) => (
        <section key={r.id} className="card form">
          <div className="row spread">
            <div>
              <h2><Link to={`/clients/${r.client_id}`}>{r.clients?.name}</Link></h2>
              <p className="muted small">{REQUEST_LABEL[r.kind]} · sent {new Date(r.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>
            </div>
            {r.clients?.phone && <a className="pill" href={`tel:${r.clients.phone}`}><Icon name="phone" size={16} /> Call</a>}
          </div>
          <div className="small" style={{ display: 'grid', gap: 4 }}>
            {r.properties && <span><b>Property:</b> {r.properties.address}</span>}
            {r.services && <span><b>Service:</b> {r.services.name}</span>}
            {r.jobs && <span><b>Visit:</b> {formatDay(r.jobs.scheduled_date)}</span>}
            {r.preferred_date && <span><b>Preferred date:</b> {formatDay(r.preferred_date)}</span>}
            {r.details && <span style={{ whiteSpace: 'pre-line' }}>{r.details}</span>}
          </div>
          {tab === 'open' && (
            <div className="row">
              {r.property_id && can('manage_schedule') && <button onClick={() => setBooking(r)}><Icon name="calendar" size={18} /> Book it</button>}
              {r.kind === 'new_service' && can('manage_billing') && (
                <Link className="pill" to={newDocLink('quote', { client: r.client_id, property: r.property_id, service: r.service_id })}><Icon name="receipt" size={16} /> Write a quote</Link>
              )}
              <button className="secondary" onClick={() => setStatus(r, 'done')}><Icon name="check" size={18} /> Mark handled</button>
              <button className="link danger" onClick={() => setStatus(r, 'declined')}>Decline</button>
            </div>
          )}
        </section>
      ))}
      </>}

      {showMessages && <section className="card">
        <div className="row spread"><h2>Client messages</h2>{unread > 0 && <span className="badge msg-queued">{unread} new</span>}</div>
        {inbox.length === 0 ? <p className="muted small" style={{ marginTop: '0.5rem' }}>No messages from clients yet.</p> : (
          <ul className="list">
            {inbox.map((m) => (
              <li key={m.id}>
                <span>
                  <strong>{m.clients?.name}</strong>{!m.read_at && <span className="badge msg-queued">New</span>}
                  <span className="muted small"> · {new Date(m.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                  <span className="small msg-body" style={{ display: 'block' }}>{m.body}</span>
                </span>
                <Link className="pill" to={`/clients/${m.client_id}`}>Reply</Link>
              </li>
            ))}
          </ul>
        )}
      </section>}

      {booking && (
        <JobDialog
          defaults={{ property_id: booking.property_id ?? undefined, scheduled_date: booking.preferred_date ?? today(), service_id: booking.service_id ?? undefined }}
          services={services}
          members={members}
          teams={teams}
          onClose={async (changed) => {
            const r = booking
            setBooking(null)
            if (changed) await setStatus(r, 'done')
          }}
        />
      )}
    </div>
  )
}
