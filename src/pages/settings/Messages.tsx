import { useEffect, useState, type FormEvent } from 'react'
import Icon from '../../components/Icon'
import { useCompany } from '../../lib/company'
import { KIND_LABEL, type Template } from '../../lib/messages'
import { supabase } from '../../lib/supabase'
import { SaveBar, Toggle, useSaver } from './parts'

export default function Messages() {
  const { companyId, isOwner } = useCompany()
  const [templates, setTemplates] = useState<Template[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void supabase.from('message_templates').select('*').eq('company_id', companyId).order('channel').order('kind').then(({ data, error }) => {
      setError(error?.message ?? null)
      setTemplates((data as Template[]) ?? [])
    })
  }, [companyId])

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {isOwner && <ReminderTiming />}
      <p className="muted small">
        These words fill themselves in: {'{client}'} {'{company}'} {'{service}'} {'{date}'} {'{address}'}. Texts open in your own texting app, ready to send.
      </p>
      {templates.map((t) => <TemplateForm key={`${t.kind}-${t.channel}`} template={t} />)}
      {isOwner && <SavedReplies />}
    </>
  )
}

const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`

function ReminderTiming() {
  const { companyId } = useCompany()
  const [form, setForm] = useState<{ reminder_hour: number; reminder_days: number } | null>(null)
  const saver = useSaver()
  useEffect(() => {
    void supabase.from('companies').select('reminder_hour, reminder_days').eq('id', companyId).single().then(({ data }) => data && setForm(data))
  }, [companyId])
  if (!form) return null
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => { saver.touch(); setForm({ ...form, [k]: Number(e.target.value) }) }
  return (
    <form className="card form" onSubmit={(e: FormEvent) => {
      e.preventDefault()
      void saver.run(async () => (await supabase.from('companies').update(form).eq('id', companyId)).error?.message)
    }}>
      <h2>When reminder emails go out</h2>
      <div className="grid2">
        <label>How far ahead
          <select value={form.reminder_days} onChange={set('reminder_days')}>
            {[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{d === 1 ? 'The day before' : `${d} days before`}</option>)}
          </select>
        </label>
        <label>Time
          <select value={form.reminder_hour} onChange={set('reminder_hour')}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourName(h)}</option>)}
          </select>
        </label>
      </div>
      <SaveBar saver={saver} />
    </form>
  )
}

function TemplateForm({ template }: { template: Template }) {
  const [t, setT] = useState(template)
  const saver = useSaver()
  const edit = (patch: Partial<Template>) => { saver.touch(); setT({ ...t, ...patch }) }
  const email = t.channel === 'email'
  return (
    <form className="card form" onSubmit={(e) => {
      e.preventDefault()
      void saver.run(async () => (await supabase.from('message_templates').update({ subject: t.subject, body: t.body, auto_send: t.auto_send })
        .eq('company_id', t.company_id).eq('kind', t.kind).eq('channel', t.channel)).error?.message)
    }}>
      <h2>{KIND_LABEL[t.kind]} {email ? 'email' : 'text'}</h2>
      {email && <Toggle name="Send automatically" on={t.auto_send} onChange={(auto_send) => edit({ auto_send })} />}
      {email && <label>Subject<input value={t.subject} onChange={(e) => edit({ subject: e.target.value })} /></label>}
      <label>Message<textarea required maxLength={2000} rows={email ? 6 : 3} value={t.body} onChange={(e) => edit({ body: e.target.value })} /></label>
      <SaveBar saver={saver} />
    </form>
  )
}

function SavedReplies() {
  const { settings, save } = useCompany()
  const [replies, setReplies] = useState(settings.quick_replies ?? [])
  const saver = useSaver()
  const edit = (i: number, patch: Partial<(typeof replies)[number]>) => { saver.touch(); setReplies(replies.map((r, j) => (j === i ? { ...r, ...patch } : r))) }
  return (
    <form className="card form" onSubmit={(e) => {
      e.preventDefault()
      void saver.run(() => save({ quick_replies: replies.map((r) => ({ name: r.name.trim(), body: r.body.trim() })) }))
    }}>
      <h2>Saved replies</h2>
      <p className="muted small">Messages you send often. Pick one on a client’s page. {'{client}'} and {'{company}'} fill themselves in.</p>
      {replies.map((r, i) => (
        <div key={i} className="subcard form">
          <label>Name<input required maxLength={40} value={r.name} placeholder="Rain delay" onChange={(e) => edit(i, { name: e.target.value })} /></label>
          <label>Message<textarea required rows={3} maxLength={1000} value={r.body} onChange={(e) => edit(i, { body: e.target.value })} /></label>
          <div><button type="button" className="link danger" onClick={() => { saver.touch(); setReplies(replies.filter((_, j) => j !== i)) }}>Remove</button></div>
        </div>
      ))}
      <div><button type="button" className="secondary" onClick={() => { saver.touch(); setReplies([...replies, { name: '', body: '' }]) }}><Icon name="plus" size={18} /> Add a reply</button></div>
      <SaveBar saver={saver} />
    </form>
  )
}
