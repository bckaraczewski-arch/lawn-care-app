import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { KIND_LABEL, type Template } from '../lib/messages'
import { supabase } from '../lib/supabase'

const TIMEZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu']

export default function Settings() {
  const { active, refresh } = useAuth()
  const companyId = active!.company_id
  const [company, setCompany] = useState({ name: '', phone: '', timezone: 'America/Chicago', reply_to_email: '' })
  const [templates, setTemplates] = useState<Template[]>([])
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void Promise.all([
      supabase.from('companies').select('name, phone, timezone, reply_to_email').eq('id', companyId).single(),
      supabase.from('message_templates').select('*').eq('company_id', companyId).order('channel').order('kind'),
    ]).then(([c, t]) => {
      if (c.data) setCompany({ name: c.data.name, phone: c.data.phone ?? '', timezone: c.data.timezone, reply_to_email: c.data.reply_to_email ?? '' })
      setTemplates((t.data as Template[]) ?? [])
    })
  }, [companyId])

  async function saveCompany(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const { error } = await supabase.from('companies').update({
      name: company.name.trim(), phone: company.phone.trim() || null, timezone: company.timezone, reply_to_email: company.reply_to_email.trim() || null,
    }).eq('id', companyId)
    if (error) return setError(error.message)
    await refresh()
    setSaved('company')
  }

  async function saveTemplate(t: Template) {
    setError(null)
    const { error } = await supabase.from('message_templates')
      .update({ subject: t.subject, body: t.body, auto_send: t.auto_send })
      .eq('company_id', companyId).eq('kind', t.kind).eq('channel', t.channel)
    if (error) setError(error.message)
    else setSaved(`${t.kind}-${t.channel}`)
  }

  const edit = (i: number, patch: Partial<Template>) => {
    setSaved(null)
    setTemplates(templates.map((t, j) => (j === i ? { ...t, ...patch } : t)))
  }

  return (
    <div className="page">
      <h1>Settings</h1>
      {error && <p className="error">{error}</p>}
      <form className="card form" onSubmit={saveCompany}>
        <h2>Company</h2>
        <label>Company name<input required value={company.name} onChange={(e) => setCompany({ ...company, name: e.target.value })} /></label>
        <div className="grid2">
          <label>Business phone<input type="tel" value={company.phone} onChange={(e) => setCompany({ ...company, phone: e.target.value })} /></label>
          <label>Time zone
            <select value={company.timezone} onChange={(e) => setCompany({ ...company, timezone: e.target.value })}>
              {TIMEZONES.map((z) => <option key={z} value={z}>{z.replace('America/', '').replace('Pacific/', '').replace('_', ' ')}</option>)}
            </select>
          </label>
        </div>
        <label>Reply-to email for client emails
          <input type="email" value={company.reply_to_email} onChange={(e) => setCompany({ ...company, reply_to_email: e.target.value })} placeholder="office@yourbusiness.com" />
        </label>
        <div className="row"><button className="accent">Save</button>{saved === 'company' && <span className="muted small">Saved</span>}</div>
      </form>

      <section className="card form">
        <h2>Client messages</h2>
        <p className="muted small">
          Placeholders: {'{client}'} {'{company}'} {'{service}'} {'{date}'} {'{address}'}. Emails marked automatic are sent by the app.
          Texts open in your own texting app, ready to send.
        </p>
        {templates.map((t, i) => (
          <div key={`${t.kind}-${t.channel}`} className="subcard form">
            <div className="row spread">
              <strong>{KIND_LABEL[t.kind]} · {t.channel === 'sms' ? 'Text' : 'Email'}</strong>
              {t.channel === 'email' && (
                <label className="check">
                  <input type="checkbox" checked={t.auto_send} onChange={(e) => edit(i, { auto_send: e.target.checked })} />
                  Send automatically
                </label>
              )}
            </div>
            {t.channel === 'email' && <label>Subject<input value={t.subject} onChange={(e) => edit(i, { subject: e.target.value })} /></label>}
            <textarea rows={t.channel === 'email' ? 5 : 3} value={t.body} onChange={(e) => edit(i, { body: e.target.value })} />
            {t.channel === 'email' && t.kind === 'reminder' && <p className="muted small">Sent after 4 PM the day before each visit.</p>}
            <div className="row">
              <button type="button" className="secondary" onClick={() => saveTemplate(t)}>Save</button>
              {saved === `${t.kind}-${t.channel}` && <span className="muted small">Saved</span>}
            </div>
          </div>
        ))}
      </section>
    </div>
  )
}
