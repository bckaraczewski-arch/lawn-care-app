import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useCompany } from '../lib/company'
import { AssigneeOptions, assigneeKey, parseAssignee } from './AssigneeSelect'
import { CustomInputs, saveAnswers, toAnswers, useCustomFields, type Answers } from './CustomFields'
import JobPhotos from './JobPhotos'
import Sheet from './Sheet'
import { supabase } from '../lib/supabase'
import { STATUS_LABEL, type Assignee, type CustomValue, type Job, type JobStatus, type Member, type Service, type Team } from '../lib/types'

interface PropertyOption { id: string; address: string; clients: { name: string } | null }

interface Props {
  job?: Job
  /** Prefill for a new job. */
  defaults?: { property_id?: string; service_id?: string; scheduled_date?: string; assignee?: Assignee; price?: number; notes?: string; quote_id?: string }
  services: Service[]
  members: Member[]
  teams: Team[]
  onClose: (changed: boolean) => void
}

/** Create a one-time job, or edit any job (move date, reassign, price, status). */
export default function JobDialog({ job, defaults, services: allServices, members, teams, onClose }: Props) {
  const { companyId, can, showMoney, feature, statusLabel } = useCompany()
  const canPrice = can('change_prices')
  const services = allServices.filter((s) => s.active || s.id === job?.service_id)
  const fields = useCustomFields('job')
  const [answers, setAnswers] = useState<Answers>({})
  const [properties, setProperties] = useState<PropertyOption[]>([])
  const [form, setForm] = useState({
    property_id: job?.property_id ?? defaults?.property_id ?? '',
    service_id: job?.service_id ?? defaults?.service_id ?? services[0]?.id ?? '',
    scheduled_date: job?.scheduled_date ?? defaults?.scheduled_date ?? '',
    assignee: assigneeKey(job ?? defaults?.assignee ?? {}),
    price: String(job?.price ?? defaults?.price ?? (services.find((s) => s.id === defaults?.service_id) ?? services[0])?.default_price ?? ''),
    notes: job?.notes ?? defaults?.notes ?? '',
    status: job?.status ?? ('scheduled' as JobStatus),
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (job || defaults?.property_id) return
    supabase
      .from('properties')
      .select('id, address, clients(name)')
      .eq('company_id', companyId)
      .order('address')
      .then(({ data }) => setProperties((data as unknown as PropertyOption[]) ?? []))
  }, [companyId, job, defaults?.property_id])

  const jobId = job?.id
  useEffect(() => {
    if (!jobId) return
    void supabase.from('custom_values').select('field_id, value').eq('job_id', jobId)
      .then(({ data }) => setAnswers(toAnswers(data as CustomValue[])))
  }, [jobId])

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    const next = { ...form, [k]: e.target.value }
    if (k === 'service_id' && !job) {
      const s = services.find((x) => x.id === e.target.value)
      if (s) next.price = String(s.default_price)
    }
    setForm(next)
  }

  // Opened straight from a link, the dialog can be on screen before the services have loaded.
  const first = services[0]
  if (!job && !form.service_id && first) setForm({ ...form, service_id: first.id, price: String(defaults?.price ?? first.default_price) })

  const close = useCallback(() => onClose(false), [onClose])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const row = {
      property_id: form.property_id,
      service_id: form.service_id,
      scheduled_date: form.scheduled_date,
      ...parseAssignee(form.assignee),
      price: Number(form.price) || 0,
      notes: form.notes,
      status: form.status,
    }
    // On another day or with another crew, the old place in the route means nothing: go last until it is set.
    const moved = job && (job.scheduled_date !== form.scheduled_date || assigneeKey(job) !== form.assignee)
    const res = job
      ? await supabase.from('jobs').update({ ...row, ...(moved && { route_order: 0 }) }).eq('id', job.id).select('id').single()
      : await supabase.from('jobs').insert({ ...row, company_id: companyId, ...(defaults?.quote_id && { quote_id: defaults.quote_id }) }).select('id').single()
    const failed = res.error?.message ?? (fields.length ? await saveAnswers(companyId, 'job', res.data!.id, fields, answers) : null)
    setBusy(false)
    // A new job that saved without its extra answers must not be added twice, so the form closes.
    if (failed && (res.error || job)) setError(failed)
    else onClose(true)
  }

  async function remove() {
    if (!job) return
    // Recurring visits are canceled, not deleted, so the plan doesn't recreate them.
    const res = job.plan_id
      ? await supabase.from('jobs').update({ status: 'canceled' }).eq('id', job.id)
      : await supabase.from('jobs').delete().eq('id', job.id)
    if (res.error) setError(res.error.message)
    else onClose(true)
  }

  return (
    <Sheet onClose={close}>
      <form className="card form dialog" onSubmit={submit}>
        <h2>{job ? 'Edit job' : 'New job'}</h2>
        {!job && !defaults?.property_id && (
          <label>Property
            <select required value={form.property_id} onChange={set('property_id')}>
              <option value="">Choose a client's property</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>{p.clients?.name} · {p.address}</option>
              ))}
            </select>
          </label>
        )}
        <div className="grid2">
          <label>Service
            <select required value={form.service_id} onChange={set('service_id')}>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label>Date<input type="date" required value={form.scheduled_date} onChange={set('scheduled_date')} /></label>
          <label>Crew
            <select value={form.assignee} onChange={set('assignee')}>
              <option value="">Unassigned</option>
              <AssigneeOptions members={members} teams={teams} />
            </select>
          </label>
          {showMoney && <label>Price ($)<input type="number" min="0" step="0.01" inputMode="decimal" value={form.price} onChange={set('price')} disabled={!canPrice} title={canPrice ? undefined : 'You don’t have permission to change prices'} /></label>}
          {job && (
            <label>Status
              <select value={form.status} onChange={set('status')}>
                {(Object.keys(STATUS_LABEL) as JobStatus[]).map((v) => <option key={v} value={v}>{statusLabel(v)}</option>)}
              </select>
            </label>
          )}
        </div>
        <CustomInputs fields={fields} answers={answers} onChange={setAnswers} />
        <label>Notes for the crew<input value={form.notes} onChange={set('notes')} /></label>
        {job?.crew_notes && <p className="small"><strong>Crew notes:</strong> {job.crew_notes}</p>}
        {job && feature('photos') && <JobPhotos jobId={job.id} />}
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button className="accent" disabled={busy}>{job ? 'Save' : 'Add job'}</button>
          <button type="button" className="secondary" onClick={() => onClose(false)}>Close</button>
          {job && (
            <button type="button" className="link danger push" onClick={remove}>
              {job.plan_id ? 'Cancel this visit' : 'Delete job'}
            </button>
          )}
        </div>
      </form>
    </Sheet>
  )
}
