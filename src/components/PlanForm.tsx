import { useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { addDays, today } from '../lib/dates'
import { isManager } from '../lib/roles'
import { supabase } from '../lib/supabase'
import { FREQUENCY_LABEL, type Frequency, type Member, type Plan, type Service } from '../lib/types'

interface Props {
  companyId: string
  propertyId: string
  services: Service[]
  members: Member[]
  plan?: Plan
  onDone: () => void
}

/** Create or edit a recurring service for one property. */
export default function PlanForm({ companyId, propertyId, services, members, plan, onDone }: Props) {
  const { active } = useAuth()
  const canPrice = isManager(active?.role)
  const [form, setForm] = useState({
    service_id: plan?.service_id ?? services[0]?.id ?? '',
    frequency: plan?.frequency ?? ('weekly' as Frequency),
    start_date: plan?.start_date ?? today(),
    end_date: plan?.end_date ?? '',
    crew_user_id: plan?.crew_user_id ?? '',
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
      frequency: form.frequency,
      start_date: form.start_date,
      end_date: form.end_date || null,
      crew_user_id: form.crew_user_id || null,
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
          <select value={form.frequency} onChange={set('frequency')}>
            {Object.entries(FREQUENCY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label>First visit<input type="date" required value={form.start_date} onChange={set('start_date')} /></label>
        <label>Last visit (optional)<input type="date" value={form.end_date} onChange={set('end_date')} /></label>
        <label>Crew
          <select value={form.crew_user_id} onChange={set('crew_user_id')}>
            <option value="">Unassigned</option>
            {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name || 'Unnamed'}</option>)}
          </select>
        </label>
        <label>Price per visit ($)<input type="number" min="0" step="0.01" inputMode="decimal" value={form.price} onChange={set('price')} disabled={!canPrice} title={canPrice ? undefined : 'Only owners and secretaries can change prices'} /></label>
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

