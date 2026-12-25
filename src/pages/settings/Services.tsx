import { useCallback, useEffect, useState, type FormEvent } from 'react'
import Icon from '../../components/Icon'
import { useCompany } from '../../lib/company'
import { money } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import type { Service } from '../../lib/types'
import { ColorPicker, MoveButtons, SaveBar, Toggle, move, useSaver } from './parts'

export default function Services() {
  const { companyId, showMoney } = useCompany()
  const [services, setServices] = useState<Service[] | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('services').select('*').eq('company_id', companyId).order('sort_order').order('name')
    setError(error?.message ?? null)
    setServices((data as Service[]) ?? [])
  }, [companyId])
  useEffect(() => {
    void load()
  }, [load])

  if (!services) return <p className="muted">Loading…</p>
  const active = services.filter((s) => s.active)
  const hidden = services.filter((s) => !s.active)

  async function reorder(from: number, by: number) {
    const next = move(active, from, by)
    setServices([...next, ...hidden])
    const results = await Promise.all(next.map((s, i) => supabase.from('services').update({ sort_order: i }).eq('id', s.id)))
    const failed = results.find((r) => r.error)?.error
    if (failed) setError(failed.message)
  }
  const done = () => { setEditing(null); void load() }

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {editing === 'new'
        ? <ServiceForm nextOrder={services.length} onDone={done} />
        : <div><button className="accent" onClick={() => setEditing('new')}><Icon name="plus" size={18} strokeWidth={2.25} /> Add service</button></div>}
      <ul className="rows">
        {active.map((s, i) => editing === s.id ? <li key={s.id}><ServiceForm service={s} nextOrder={0} onDone={done} /></li> : (
          <li key={s.id} className="item">
            <span className="swatch small" style={{ background: s.color ?? 'var(--raised-2)' }} />
            <span className="main">
              <strong>{s.name}</strong>
              <span className="muted small">{showMoney && `${money(s.default_price)}, `}{s.default_minutes} min{!s.client_visible && ', office only'}</span>
            </span>
            <MoveButtons name={s.name} index={i} count={active.length} onMove={(by) => void reorder(i, by)} />
            <button className="link" onClick={() => setEditing(s.id)} aria-label={`Edit ${s.name}`}>Edit</button>
          </li>
        ))}
      </ul>
      {active.length === 0 && <p className="muted">No services yet. Add the first thing you offer.</p>}
      {hidden.length > 0 && (
        <section className="card">
          <h2>No longer offered</h2>
          <ul className="list">
            {hidden.map((s) => (
              <li key={s.id}><span className="muted">{s.name}</span>
                <button className="link" onClick={async () => { await supabase.from('services').update({ active: true }).eq('id', s.id); void load() }}>Offer again</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

function ServiceForm({ service, nextOrder, onDone }: { service?: Service; nextOrder: number; onDone: () => void }) {
  const { companyId, showMoney } = useCompany()
  const [form, setForm] = useState({
    name: service?.name ?? '', price: String(service?.default_price ?? ''), minutes: String(service?.default_minutes ?? 30),
    description: service?.description ?? '', color: service?.color ?? null as string | null, client_visible: service?.client_visible ?? true,
  })
  const saver = useSaver()
  const set = (k: 'name' | 'price' | 'minutes' | 'description') => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault()
    const row = {
      name: form.name.trim(), default_price: Number(form.price) || 0, default_minutes: Number(form.minutes) || 30,
      description: form.description.trim(), color: form.color, client_visible: form.client_visible,
    }
    const ok = await saver.run(async () => (service
      ? await supabase.from('services').update(row).eq('id', service.id)
      : await supabase.from('services').insert({ ...row, company_id: companyId, sort_order: nextOrder })).error?.message)
    if (ok) onDone()
  }

  async function remove() {
    if (!service) return
    const ok = await saver.run(async () => {
      const { error } = await supabase.from('services').delete().eq('id', service.id)
      // Jobs already use it: keep it for their history and stop offering it.
      if (error?.code === '23503') return (await supabase.from('services').update({ active: false }).eq('id', service.id)).error?.message
      return error?.message
    })
    if (ok) onDone()
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>{service ? 'Edit service' : 'New service'}</h2>
      <label>Name<input required maxLength={100} value={form.name} onChange={set('name')} placeholder="Snow removal" /></label>
      <div className="grid2">
        {showMoney && <label>Standard price ($)<input type="number" min="0" step="0.01" inputMode="decimal" value={form.price} onChange={set('price')} /></label>}
        <label>Usual time (minutes)<input type="number" min="1" step="1" inputMode="numeric" required value={form.minutes} onChange={set('minutes')} /></label>
      </div>
      <label>Description for clients<textarea rows={2} maxLength={500} value={form.description} onChange={set('description')} /></label>
      <div className="field"><span>Color on the schedule</span><ColorPicker label="Color on the schedule" value={form.color} onChange={(color) => setForm({ ...form, color })} /></div>
      <Toggle name="Clients can request it" help="Shows it in the client portal." on={form.client_visible} onChange={(client_visible) => setForm({ ...form, client_visible })} />
      {service && <p className="muted small">A new price applies to new jobs. Jobs and recurring services already booked keep their price.</p>}
      <SaveBar saver={saver} label={service ? 'Save' : 'Add service'}>
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
        {service && <button type="button" className="link danger push" onClick={remove}>Remove</button>}
      </SaveBar>
    </form>
  )
}
