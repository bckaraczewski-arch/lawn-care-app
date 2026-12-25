import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../lib/auth'
import { useCompany } from '../../lib/company'
import { supabase } from '../../lib/supabase'
import { SaveBar, useSaver } from './parts'

const TIMEZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu']

export default function Business() {
  const { refresh } = useAuth()
  const { companyId } = useCompany()
  const [form, setForm] = useState<{ name: string; phone: string; timezone: string; reply_to_email: string } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const saver = useSaver()

  useEffect(() => {
    void supabase.from('companies').select('name, phone, timezone, reply_to_email').eq('id', companyId).single().then(({ data, error }) => {
      if (error) return setLoadError(error.message)
      setForm({ name: data.name, phone: data.phone ?? '', timezone: data.timezone, reply_to_email: data.reply_to_email ?? '' })
    })
  }, [companyId])

  if (!form) return loadError ? <p className="error">{loadError}</p> : <p className="muted">Loading…</p>
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => { saver.touch(); setForm({ ...form, [k]: e.target.value }) }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void saver.run(async () => {
      const { error } = await supabase.from('companies').update({
        name: form.name.trim(), phone: form.phone.trim() || null, timezone: form.timezone, reply_to_email: form.reply_to_email.trim() || null,
      }).eq('id', companyId)
      if (!error) await refresh()
      return error?.message
    })
  }

  return (
    <form className="card form" onSubmit={submit}>
      <label>Company name<input required maxLength={120} value={form.name} onChange={set('name')} /></label>
      <div className="grid2">
        <label>Business phone<input type="tel" value={form.phone} onChange={set('phone')} /></label>
        <label>Time zone
          <select value={form.timezone} onChange={set('timezone')}>
            {[...new Set([...TIMEZONES, form.timezone])].map((z) => <option key={z} value={z}>{z.replace('America/', '').replace('Pacific/', '').replace('_', ' ')}</option>)}
          </select>
        </label>
      </div>
      <label>Reply-to email for client emails
        <input type="email" value={form.reply_to_email} onChange={set('reply_to_email')} placeholder="office@yourbusiness.com" />
      </label>
      <SaveBar saver={saver} />
    </form>
  )
}
