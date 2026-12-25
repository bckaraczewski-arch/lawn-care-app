import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { useCompany } from '../lib/company'
import { initials } from '../lib/names'
import { supabase } from '../lib/supabase'
import type { Client } from '../lib/types'

type ClientRow = Client & { properties: { address: string }[] }

export default function Clients() {
  const { companyId, can, menuLabel } = useCompany()
  const navigate = useNavigate()
  const canEdit = can('manage_clients')
  const [clients, setClients] = useState<ClientRow[]>([])
  const [query, setQuery] = useState('')
  const [params] = useSearchParams()
  const [adding, setAdding] = useState(canEdit && params.get('add') === '1')
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '', city: '', zip: '' })
  const [textsOk, setTextsOk] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!companyId) return
    const { data } = await supabase
      .from('clients')
      .select('*, properties(address)')
      .eq('company_id', companyId)
      .eq('archived', false)
      .order('name')
    setClients((data as ClientRow[]) ?? [])
  }, [companyId])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return clients
    return clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone?.includes(q) ||
        c.properties.some((p) => p.address.toLowerCase().includes(q)),
    )
  }, [clients, query])

  async function addClient(e: FormEvent) {
    e.preventDefault()
    if (!companyId) return
    setError(null)
    const { data: client, error } = await supabase
      .from('clients')
      .insert({ company_id: companyId, name: form.name.trim(), phone: form.phone.trim() || null, email: form.email.trim() || null, sms_opt_in: textsOk })
      .select()
      .single()
    if (error) return setError(error.message)
    if (form.address.trim()) {
      const { error: pErr } = await supabase.from('properties').insert({
        company_id: companyId,
        client_id: client.id,
        address: form.address.trim(),
        city: form.city.trim(),
        zip: form.zip.trim(),
      })
      if (pErr) return setError(pErr.message)
    }
    navigate(`/clients/${client.id}`)
  }

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">{clients.length} active</p>
          <h1>{menuLabel('clients')}</h1>
        </div>
        {canEdit && !adding && <button onClick={() => setAdding(true)}><Icon name="plus" size={18} strokeWidth={2.25} /> Add client</button>}
      </div>

      {adding && (
        <form className="card form" onSubmit={addClient}>
          <h2>New client</h2>
          <label>Name<input required value={form.name} onChange={set('name')} /></label>
          <div className="grid2">
            <label>Phone<input type="tel" value={form.phone} onChange={set('phone')} /></label>
            <label>Email<input type="email" value={form.email} onChange={set('email')} /></label>
          </div>
          <label className="check">
            <input type="checkbox" checked={textsOk} onChange={(e) => setTextsOk(e.target.checked)} />
            Client agreed to receive text updates
          </label>
          <label>Service address<input value={form.address} onChange={set('address')} placeholder="123 Main St" /></label>
          <div className="grid2">
            <label>City<input value={form.city} onChange={set('city')} /></label>
            <label>ZIP<input value={form.zip} onChange={set('zip')} inputMode="numeric" /></label>
          </div>
          {error && <p className="error">{error}</p>}
          <div className="row">
            <button className="accent">Save client</button>
            <button type="button" className="secondary" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      )}

      <input type="search" placeholder="Search name, phone or address" value={query} onChange={(e) => setQuery(e.target.value)} />

      {filtered.length === 0 ? (
        <p className="muted">{clients.length ? 'No matches.' : 'No clients yet.'}</p>
      ) : (
        <ul className="rows">
          {filtered.map((c) => (
            <li key={c.id}>
              <Link className="item" to={`/clients/${c.id}`}>
                <span className="avatar">{initials(c.name)}</span>
                <span className="main">
                  <strong>{c.name}</strong>
                  <span className="muted small">{c.properties.map((p) => p.address).join(', ') || 'No address'}</span>
                </span>
                <Icon name="chevronRight" size={18} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
