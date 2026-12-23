import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import ClientMessages from '../components/ClientMessages'
import Icon from '../components/Icon'
import PortalInvite from '../components/PortalInvite'
import JobDialog from '../components/JobDialog'
import PlanForm from '../components/PlanForm'
import { useAuth } from '../lib/auth'
import { formatDay, money, today } from '../lib/dates'
import { isManager, isStaff } from '../lib/roles'
import { supabase } from '../lib/supabase'
import { FREQUENCY_LABEL, JOB_SELECT, STATUS_LABEL, type Client, type JobRow, type Plan, type Property } from '../lib/types'
import { useCompanyLookups } from '../lib/useCompanyData'

type PropertyWithPlans = Property & { recurring_plans: Plan[] }

export default function ClientDetail() {
  const { id = '' } = useParams()
  const { active } = useAuth()
  const isOwner = isStaff(active?.role)
  const showMoney = isManager(active?.role)
  const companyId = active!.company_id
  const { services, members, memberName } = useCompanyLookups()
  const [client, setClient] = useState<Client | null>(null)
  const [properties, setProperties] = useState<PropertyWithPlans[]>([])
  const [jobs, setJobs] = useState<JobRow[]>([])
  const [editing, setEditing] = useState(false)
  const [planFor, setPlanFor] = useState<{ propertyId: string; plan?: Plan } | null>(null)
  const [addingProperty, setAddingProperty] = useState(false)
  const [jobDialog, setJobDialog] = useState<{ job?: JobRow; propertyId?: string } | null>(null)

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([
      supabase.from('clients').select('*').eq('id', id).single(),
      supabase.from('properties').select('*, recurring_plans(*)').eq('client_id', id).order('created_at'),
    ])
    setClient(c.data as Client)
    const props = (p.data as PropertyWithPlans[]) ?? []
    setProperties(props)
    if (props.length) {
      const j = await supabase
        .from('jobs')
        .select(JOB_SELECT)
        .in('property_id', props.map((x) => x.id))
        .gte('scheduled_date', today())
        .neq('status', 'canceled')
        .order('scheduled_date')
        .limit(20)
      setJobs((j.data as JobRow[]) ?? [])
    } else setJobs([])
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  if (!client) return <div className="page"><p className="muted">Loading…</p></div>
  const serviceName = (sid: string) => services.find((s) => s.id === sid)?.name ?? 'Service'

  return (
    <div className="page">
      <Link to="/clients" className="back"><Icon name="chevronLeft" size={18} /> Clients</Link>
      {editing ? (
        <ClientForm client={client} onDone={() => { setEditing(false); void load() }} />
      ) : (
        <section className="hero">
          <div className="row spread">
            <h1>{client.name}</h1>
            {isOwner && <button className="link" onClick={() => setEditing(true)}>Edit</button>}
          </div>
          <div className="row">
            {client.phone && <a className="pill" href={`tel:${client.phone}`}>Call {client.phone}</a>}
            {client.phone && <a className="pill" href={`sms:${client.phone}`}>Text</a>}
            {client.email && <a className="pill" href={`mailto:${client.email}`}>{client.email}</a>}
          </div>
          {client.notes && <p style={{ margin: 0 }}>{client.notes}</p>}
          {showMoney && <PortalInvite client={client} />}
        </section>
      )}

      {properties.map((p) => (
        <section className="card" key={p.id}>
          <h2>{p.address}{p.city && `, ${p.city}`}</h2>
          <p className="muted small">
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p.address, p.city, p.state, p.zip].filter(Boolean).join(' '))}`} target="_blank" rel="noreferrer">Map</a>
            {p.gate_code && <> · Gate code {p.gate_code}</>}
            {p.notes && <> · {p.notes}</>}
          </p>
          <h3>Recurring services</h3>
          {p.recurring_plans.filter((x) => x.active).length === 0 && <p className="muted small">None yet.</p>}
          <ul className="list">
            {p.recurring_plans.filter((x) => x.active).map((plan) => (
              <li key={plan.id}>
                <span>
                  <strong>{serviceName(plan.service_id)}</strong> · {FREQUENCY_LABEL[plan.frequency]}{showMoney && ` · ${money(plan.price)}`}
                  <span className="muted small"> · {memberName(plan.crew_user_id)} · from {formatDay(plan.start_date)}</span>
                </span>
                {isOwner && (
                  <span className="row">
                    <button className="link" onClick={() => setPlanFor({ propertyId: p.id, plan })}>Edit</button>
                    <button className="link danger" onClick={async () => {
                      await supabase.from('recurring_plans').update({ active: false }).eq('id', plan.id)
                      void load()
                    }}>Stop</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {planFor?.propertyId === p.id ? (
            <PlanForm
              key={planFor.plan?.id ?? 'new'}
              companyId={companyId}
              propertyId={p.id}
              services={services}
              members={members}
              plan={planFor.plan}
              onDone={() => { setPlanFor(null); void load() }}
            />
          ) : (
            isOwner && services.length > 0 && (
              <div className="row">
                <button className="secondary" onClick={() => setPlanFor({ propertyId: p.id })}>Add recurring service</button>
                <button className="secondary" onClick={() => setJobDialog({ propertyId: p.id })}>Add one-time job</button>
              </div>
            )
          )}
        </section>
      ))}

      {isOwner && (addingProperty ? (
        <PropertyForm companyId={companyId} clientId={client.id} onDone={() => { setAddingProperty(false); void load() }} />
      ) : (
        <button className="secondary" onClick={() => setAddingProperty(true)}>Add another property</button>
      ))}

      <section className="card">
        <h2>Upcoming visits</h2>
        {jobs.length === 0 ? <p className="muted small">Nothing scheduled.</p> : (
          <ul className="list">
            {jobs.map((j) => (
              <li key={j.id}>
                <span>
                  {formatDay(j.scheduled_date)} · <strong>{j.services?.name}</strong>
                  <span className="muted small"> · {j.properties?.address} · {memberName(j.crew_user_id)}</span>
                </span>
                <span className="row">
                  {j.status !== 'scheduled' && <span className={`badge status-${j.status}`}>{STATUS_LABEL[j.status]}</span>}
                  {isOwner && <button className="link" onClick={() => setJobDialog({ job: j })}>Edit</button>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {isOwner && <ClientMessages client={client} />}

      {jobDialog && (
        <JobDialog
          job={jobDialog.job}
          defaults={{ property_id: jobDialog.propertyId, scheduled_date: today() }}
          services={services}
          members={members}
          onClose={(changed) => { setJobDialog(null); if (changed) void load() }}
        />
      )}
    </div>
  )
}

function ClientForm({ client, onDone }: { client: Client; onDone: () => void }) {
  const navigate = useNavigate()
  const [form, setForm] = useState({
    name: client.name, phone: client.phone ?? '', email: client.email ?? '', notes: client.notes, sms_opt_in: client.sms_opt_in,
  })
  const [error, setError] = useState<string | null>(null)
  const set = (k: 'name' | 'phone' | 'email' | 'notes') => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('clients').update({
      name: form.name.trim(), phone: form.phone.trim() || null, email: form.email.trim() || null, notes: form.notes, sms_opt_in: form.sms_opt_in,
    }).eq('id', client.id)
    if (error) setError(error.message)
    else onDone()
  }

  async function archive() {
    await supabase.from('clients').update({ archived: true }).eq('id', client.id)
    navigate('/clients')
  }

  return (
    <form className="card form" onSubmit={submit}>
      <label>Name<input required value={form.name} onChange={set('name')} /></label>
      <div className="grid2">
        <label>Phone<input type="tel" value={form.phone} onChange={set('phone')} /></label>
        <label>Email<input type="email" value={form.email} onChange={set('email')} /></label>
      </div>
      <label>Notes<input value={form.notes} onChange={set('notes')} /></label>
      <label className="check">
        <input type="checkbox" checked={form.sms_opt_in} onChange={(e) => setForm({ ...form, sms_opt_in: e.target.checked })} />
        Client agreed to receive text updates
      </label>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="accent">Save</button>
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
        <button type="button" className="link danger push" onClick={archive}>Archive client</button>
      </div>
    </form>
  )
}

function PropertyForm({ companyId, clientId, onDone }: { companyId: string; clientId: string; onDone: () => void }) {
  const [form, setForm] = useState({ address: '', city: '', state: '', zip: '', gate_code: '', notes: '' })
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('properties').insert({ ...form, company_id: companyId, client_id: clientId })
    if (error) setError(error.message)
    else onDone()
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>New property</h2>
      <label>Address<input required value={form.address} onChange={set('address')} /></label>
      <div className="grid3">
        <label>City<input value={form.city} onChange={set('city')} /></label>
        <label>State<input value={form.state} onChange={set('state')} maxLength={2} /></label>
        <label>ZIP<input value={form.zip} onChange={set('zip')} inputMode="numeric" /></label>
      </div>
      <div className="grid2">
        <label>Gate code<input value={form.gate_code} onChange={set('gate_code')} /></label>
        <label>Notes<input value={form.notes} onChange={set('notes')} placeholder="Dog in backyard" /></label>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="accent">Save property</button>
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}
