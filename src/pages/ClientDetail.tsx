import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import ClientBilling from '../components/ClientBilling'
import ClientMessages from '../components/ClientMessages'
import Icon from '../components/Icon'
import PortalInvite from '../components/PortalInvite'
import JobDialog from '../components/JobDialog'
import PlanForm from '../components/PlanForm'
import { CustomAnswers, CustomInputs, saveAnswers, toAnswers, useCustomFields } from '../components/CustomFields'
import { useCompany } from '../lib/company'
import { formatDay, money, today } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { JOB_SELECT, type Client, type CustomField, type CustomValue, type JobRow, type Plan, type Property } from '../lib/types'
import { useCompanyLookups } from '../lib/useCompanyData'

type PropertyWithPlans = Property & { recurring_plans: Plan[]; custom_values: CustomValue[] }
type ClientWithAnswers = Client & { custom_values: CustomValue[] }

export default function ClientDetail() {
  const { id = '' } = useParams()
  const { companyId, can, feature, showMoney, menuLabel, statusLabel, repeatLabel } = useCompany()
  const canEdit = can('manage_clients')
  const canBook = can('manage_schedule')
  const recurring = feature('recurring')
  const { services, members, teams, assigneeName } = useCompanyLookups()
  const clientFields = useCustomFields('client')
  const propertyFields = useCustomFields('property')
  const [client, setClient] = useState<ClientWithAnswers | null>(null)
  const [editingProperty, setEditingProperty] = useState<string | null>(null)
  const [properties, setProperties] = useState<PropertyWithPlans[]>([])
  const [jobs, setJobs] = useState<JobRow[]>([])
  const [editing, setEditing] = useState(false)
  const [planFor, setPlanFor] = useState<{ propertyId: string; plan?: Plan } | null>(null)
  const [addingProperty, setAddingProperty] = useState(false)
  const [jobDialog, setJobDialog] = useState<{ job?: JobRow; propertyId?: string } | null>(null)

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([
      supabase.from('clients').select('*, custom_values(field_id, value)').eq('id', id).single(),
      supabase.from('properties').select('*, recurring_plans(*), custom_values(field_id, value)').eq('client_id', id).order('created_at'),
    ])
    setClient(c.data as ClientWithAnswers)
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
      <Link to="/clients" className="back"><Icon name="chevronLeft" size={18} /> {menuLabel('clients')}</Link>
      {editing ? (
        <ClientForm client={client} fields={clientFields} onDone={() => { setEditing(false); void load() }} />
      ) : (
        <section className="hero">
          <div className="row spread">
            <h1>{client.name}</h1>
            {canEdit && <button className="link" onClick={() => setEditing(true)}>Edit</button>}
          </div>
          <div className="row">
            {client.phone && <a className="pill" href={`tel:${client.phone}`}>Call {client.phone}</a>}
            {client.phone && client.sms_opt_in && <a className="pill" href={`sms:${client.phone}`}>Text</a>}
            {client.email && <a className="pill" href={`mailto:${client.email}`}>{client.email}</a>}
          </div>
          {client.notes && <p style={{ margin: 0 }}>{client.notes}</p>}
          <CustomAnswers fields={clientFields} answers={toAnswers(client.custom_values)} />
          {can('invite_people') && <PortalInvite client={client} />}
        </section>
      )}

      {properties.map((p) => editingProperty === p.id ? (
        <PropertyForm key={p.id} property={p} fields={propertyFields} companyId={companyId} clientId={client.id} onDone={() => { setEditingProperty(null); void load() }} />
      ) : (
        <section className="card" key={p.id}>
          <div className="row spread nowrap">
            <h2>{p.address}{p.city && `, ${p.city}`}</h2>
            {canEdit && <button className="link" onClick={() => setEditingProperty(p.id)}>Edit</button>}
          </div>
          <p className="muted small">
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p.address, p.city, p.state, p.zip].filter(Boolean).join(' '))}`} target="_blank" rel="noreferrer">Map</a>
            {p.gate_code && <> · Gate code {p.gate_code}</>}
            {p.notes && <> · {p.notes}</>}
          </p>
          <CustomAnswers fields={propertyFields} answers={toAnswers(p.custom_values)} />
          {recurring && <>
          <h3>Recurring services</h3>
          {p.recurring_plans.filter((x) => x.active).length === 0 && <p className="muted small">None yet.</p>}
          <ul className="list">
            {p.recurring_plans.filter((x) => x.active).map((plan) => (
              <li key={plan.id}>
                <span>
                  <strong>{serviceName(plan.service_id)}</strong> · {repeatLabel(plan)}{showMoney && ` · ${money(plan.price)}`}
                  <span className="muted small"> · {assigneeName(plan)} · from {formatDay(plan.start_date)}</span>
                </span>
                {canBook && (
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
          </>}
          {planFor?.propertyId === p.id ? (
            <PlanForm
              key={planFor.plan?.id ?? 'new'}
              companyId={companyId}
              propertyId={p.id}
              services={services}
              members={members}
              teams={teams}
              plan={planFor.plan}
              onDone={() => { setPlanFor(null); void load() }}
            />
          ) : (
            canBook && services.some((s) => s.active) && (
              <div className="row">
                {recurring && <button className="secondary" onClick={() => setPlanFor({ propertyId: p.id })}>Add recurring service</button>}
                <button className="secondary" onClick={() => setJobDialog({ propertyId: p.id })}>Add one-time job</button>
              </div>
            )
          )}
        </section>
      ))}

      {canEdit && (addingProperty ? (
        <PropertyForm fields={propertyFields} companyId={companyId} clientId={client.id} onDone={() => { setAddingProperty(false); void load() }} />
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
                  <span className="muted small"> · {j.properties?.address} · {assigneeName(j)}</span>
                </span>
                <span className="row">
                  {j.status !== 'scheduled' && <span className={`badge status-${j.status}`}>{statusLabel(j.status)}</span>}
                  {canBook && <button className="link" onClick={() => setJobDialog({ job: j })}>Edit</button>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {can('view_billing') && <ClientBilling clientId={client.id} />}

      {can('message_clients') && <ClientMessages client={client} />}

      {jobDialog && (
        <JobDialog
          job={jobDialog.job}
          defaults={{ property_id: jobDialog.propertyId, scheduled_date: today() }}
          services={services}
          members={members}
          teams={teams}
          onClose={(changed) => { setJobDialog(null); if (changed) void load() }}
        />
      )}
    </div>
  )
}

function ClientForm({ client, fields, onDone }: { client: ClientWithAnswers; fields: CustomField[]; onDone: () => void }) {
  const navigate = useNavigate()
  const { companyId } = useCompany()
  const [answers, setAnswers] = useState(() => toAnswers(client.custom_values))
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
    const failed = error?.message ?? (fields.length ? await saveAnswers(companyId, 'client', client.id, fields, answers) : null)
    if (failed) setError(failed)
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
      <CustomInputs fields={fields} answers={answers} onChange={setAnswers} />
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

interface PropertyFormProps { property?: PropertyWithPlans; fields: CustomField[]; companyId: string; clientId: string; onDone: () => void }

function PropertyForm({ property, fields, companyId, clientId, onDone }: PropertyFormProps) {
  const [form, setForm] = useState({
    address: property?.address ?? '', city: property?.city ?? '', state: property?.state ?? '', zip: property?.zip ?? '',
    gate_code: property?.gate_code ?? '', notes: property?.notes ?? '',
  })
  const [answers, setAnswers] = useState(() => toAnswers(property?.custom_values))
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault()
    const res = property
      ? await supabase.from('properties').update(form).eq('id', property.id).select('id').single()
      : await supabase.from('properties').insert({ ...form, company_id: companyId, client_id: clientId }).select('id').single()
    const failed = res.error?.message ?? (fields.length ? await saveAnswers(companyId, 'property', res.data!.id, fields, answers) : null)
    if (failed && (res.error || property)) setError(failed)
    else onDone()
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>{property ? 'Edit property' : 'New property'}</h2>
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
      <CustomInputs fields={fields} answers={answers} onChange={setAnswers} />
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="accent">Save property</button>
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}
