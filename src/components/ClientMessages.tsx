import { useCallback, useEffect, useState } from 'react'
import { useCompany } from '../lib/company'
import Icon from './Icon'
import { KIND_LABEL, smsHref, type MessageRow } from '../lib/messages'
import { supabase } from '../lib/supabase'
import type { Client } from '../lib/types'

const STATUS_TEXT: Record<MessageRow['status'], string> = {
  queued: 'Sending soon',
  sent: 'Sent',
  sent_from_phone: 'Texted from phone',
  failed: 'Failed',
  skipped: 'Skipped',
}

/** Message history for one client, plus a quick text box (opens the owner's own texting app). */
export default function ClientMessages({ client }: { client: Client }) {
  const { companyId, feature, settings, name: company } = useCompany()
  const portal = feature('messages')
  const canText = Boolean(client.phone && client.sms_opt_in)
  const quick = settings.quick_replies ?? []
  const fill = (body: string) => body.replaceAll('{client}', client.name.split(' ')[0]).replaceAll('{company}', company)
  const [messages, setMessages] = useState<MessageRow[]>([])
  const [draft, setDraft] = useState('')
  const [reply, setReply] = useState('')

  async function sendPortal() {
    if (!reply.trim()) return
    await supabase.from('messages').insert({
      company_id: companyId, client_id: client.id, kind: 'custom', channel: 'portal', direction: 'out',
      to_address: 'portal', body: reply.trim(), status: 'sent', sent_at: new Date().toISOString(),
    })
    setReply('')
    void load()
  }

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('messages')
      .select('id, kind, channel, direction, to_address, subject, body, status, error, created_at, read_at')
      .eq('client_id', client.id)
      .order('created_at', { ascending: false })
      .limit(50)
    const rows = (data as MessageRow[]) ?? []
    setMessages(rows)
    // Opening the client's page counts as reading their portal messages.
    const unread = rows.filter((m) => m.direction === 'in' && !m.read_at).map((m) => m.id)
    if (unread.length) await supabase.from('messages').update({ read_at: new Date().toISOString() }).in('id', unread)
  }, [client.id])

  useEffect(() => {
    void load()
  }, [load])

  async function logText() {
    if (!client.phone || !draft.trim()) return
    await supabase.from('messages').insert({
      company_id: companyId, client_id: client.id, kind: 'custom', channel: 'sms',
      to_address: client.phone, body: draft.trim(), status: 'sent_from_phone',
    })
    setDraft('')
    void load()
  }

  return (
    <section className="card form">
      <h2>Messages</h2>
      {quick.length > 0 && (canText || portal) && (
        <select value="" aria-label="Use a saved reply" onChange={(e) => {
          const body = fill(quick[Number(e.target.value)].body)
          if (canText) setDraft(body)
          if (portal) setReply(body)
        }}>
          <option value="" disabled>Use a saved reply…</option>
          {quick.map((q, i) => <option key={i} value={i}>{q.name}</option>)}
        </select>
      )}
      {client.phone && canText ? (
        <div className="row">
          <input placeholder={`Text ${client.name.split(' ')[0]}…`} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <a className={`pill ${draft.trim() ? '' : 'disabled'}`} href={draft.trim() ? smsHref(client.phone, draft.trim()) : undefined} onClick={logText}>
            Open in Messages
          </a>
        </div>
      ) : (
        <p className="muted small">{client.phone ? `${client.name.split(' ')[0]} hasn’t agreed to texts. If they say yes, tick the box under Edit.` : 'Add a phone number to text this client.'}</p>
      )}
      {portal && <form className="row" onSubmit={(e) => { e.preventDefault(); void sendPortal() }}>
        <input placeholder="Reply in the client portal…" value={reply} onChange={(e) => setReply(e.target.value)} />
        <button className="secondary" disabled={!reply.trim()}><Icon name="send" size={16} /> Send</button>
      </form>}
      {!client.email && <p className="muted small">Add an email address to send automatic reminders and job-complete emails.</p>}
      {messages.length === 0 ? (
        <p className="muted small">No messages yet.</p>
      ) : (
        <ul className="list">
          {messages.map((m) => (
            <li key={m.id} className="message">
              <span>
                <strong>{m.direction === 'in' ? `From ${client.name.split(' ')[0]}` : KIND_LABEL[m.kind]}</strong>
                <span className="muted small"> · {m.channel === 'sms' ? 'Text' : m.channel === 'portal' ? 'Portal' : 'Email'} · {new Date(m.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                <span className="small msg-body">{m.channel === 'email' && m.subject ? `${m.subject}: ` : ''}{m.body}</span>
                {m.status === 'failed' && m.error && <span className="error small">{m.error}</span>}
              </span>
              {m.direction === 'out' && m.channel !== 'portal' && <span className={`badge msg-${m.status}`}>{STATUS_TEXT[m.status]}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
