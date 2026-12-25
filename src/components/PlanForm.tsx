import { useState, type FormEvent } from 'react'
import { useCompany } from '../lib/company'
import { addDays, today } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { FREQUENCY_LABEL, type Frequency, type Member, type Plan, type Service, type Team } from '../lib/types'
import { AssigneeOptions, assigneeKey, parseAssignee } from './AssigneeSelect'

interface Props {
  companyId: string
  propertyId: string
  services: Service[]
  members: Member[]
  teams: Team[]
  plan?: Plan
  onDone: () => void
}

/** Create or edit a recurring service for one property. */
export default function PlanForm({ companyId, propertyId, services: allServices, members, teams, plan, onDone }: Props) {
  const { can, showMoney, settings, repeatLabel } = useCompany()
  const canPrice = can('change_prices')
  const services = allServices.filter((s) => s.active || s.id === plan?.service_id)
  // The owner's repeat choices, plus whatever this plan already uses. Custom ones are "custom:<days>".
  const current = plan && (plan.frequency === 'custom' ? `custom:${plan.interval_days}` : plan.frequency)
  const repeats = [
    ...Object.keys(FREQUENCY_LABEL).filter((f) => !settings.hidden_repeats?.includes(f)),
    ...(settings.repeats ?? []).map((r) => `custom:${r.days}`),
  ]
  if (current && !repeats.includes(current)) repeats.push(current)
  const splitRepeat = (v: string) => ({
    frequency: v.split(':')[0] as Frequency, interval_days: v.startsWith('custom:') ? Number(v.slice(7)) : null,
  })
  const [form, setForm] = useState({
    service_id: plan?.service_id ?? services[0]?.id ?? '',
    repeat: current ?? repeats[0] ?? 'weekly',
    start_date: plan?.start_date ?? today(),
    end_date: plan?.end_date ?? '',
    assignee: assigneeKey(plan ?? {}),
    price: String(plan?.price ?? services[0]?.default_price ?? ''),
    notes: plan?.notes ?? '',
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    const next = { ...form, [k]: e.target.value }
    if (k === 'service_id' && !plan) {
      const s = services.find((x) => x.id === e.target.value)
      if (s) next.price = String(s.default_price)
    }
    setForm(next)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const row = {
      company_id: companyId,
      property_id: propertyId,
      service_id: form.service_id,
      ...splitRepeat(form.repeat),
      start_date: form.start_date,
      end_date: form.end_date || null,
      ...parseAssignee(form.assignee),
      price: Number(form.price) || 0,
      notes: form.notes,
    }
    const res = plan
      ? await supabase.from('recurring_plans').update(row).eq('id', plan.id)
      : await supabase.from('recurring_plans').insert(row)
    if (!res.error) {
      // Fill the next 8 weeks right away so the jobs show on the schedule.
      await supabase.rpc('generate_jobs', { cid: companyId, through_date: addDays(today(), 56) })
    }
    setBusy(false)
    if (res.error) setError(res.error.message)
    else onDone()
  }

  return (
    <form className="form subcard" onSubmit={submit}>
      <div className="grid2">
        <label>Service
          <select value={form.service_id} onChange={set('service_id')} required>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>How often
          <select value={form.repeat} onChange={set('repeat')}>
            {repeats.map((v) => <option key={v} value={v}>{repeatLabel(splitRepeat(v))}</option>)}
          </select>
        </label>
        <label>First visit<input type="date" required value={form.start_date} onChange={set('start_date')} /></label>
        <label>Last visit (optional)<input type="date" value={form.end_date} onChange={set('end_date')} /></label>
        <label>Crew
          <select value={form.assignee} onChange={set('assignee')}>
            <option value="">Unassigned</option>
            <AssigneeOptions members={members} teams={teams} />
          </select>
        </label>
        {showMoney && <label>Price per visit ($)<input type="number" min="0" step="0.01" inputMode="decimal" value={form.price} onChange={set('price')} disabled={!canPrice} title={canPrice ? undefined : 'You don’t have permission to change prices'} /></label>}
      </div>
      <label>Notes for the crew<input value={form.notes} onChange={set('notes')} placeholder="Bag clippings, watch for dog" /></label>
      {plan && <p className="muted small">Saving updates all future visits that haven't been moved or started.</p>}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="accent" disabled={busy}>{plan ? 'Save changes' : 'Add recurring service'}</button>
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

