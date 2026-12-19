import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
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
  const { active } = useAuth()
  const [messages, setMessages] = useState<MessageRow[]>([])
  const [draft, setDraft] = useState('')

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('messages')
      .select('id, kind, channel, to_address, subject, body, status, error, created_at')
      .eq('client_id', client.id)
      .order('created_at', { ascending: false })
      .limit(50)
    setMessages((data as MessageRow[]) ?? [])
  }, [client.id])

  useEffect(() => {
    void load()
  }, [load])

  async function logText() {
    if (!client.phone || !draft.trim()) return
    await supabase.from('messages').insert({
      company_id: active!.company_id, client_id: client.id, kind: 'custom', channel: 'sms',
      to_address: client.phone, body: draft.trim(), status: 'sent_from_phone',
    })
    setDraft('')
    void load()
  }

  return (
    <section className="card">
      <h2>Messages</h2>
      {client.phone ? (
        <div className="row">
          <input placeholder={`Text ${client.name.split(' ')[0]}…`} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <a className={`pill ${draft.trim() ? '' : 'disabled'}`} href={draft.trim() ? smsHref(client.phone, draft.trim()) : undefined} onClick={logText}>
            Open in Messages
          </a>
        </div>
      ) : (
        <p className="muted small">Add a phone number to text this client.</p>
      )}
      {!client.email && <p className="muted small">Add an email address to send automatic reminders and job-complete emails.</p>}
      {messages.length === 0 ? (
        <p className="muted small">No messages yet.</p>
      ) : (
        <ul className="list">
          {messages.map((m) => (
            <li key={m.id} className="message">
              <span>
                <strong>{KIND_LABEL[m.kind]}</strong>
                <span className="muted small"> · {m.channel === 'sms' ? 'Text' : 'Email'} · {new Date(m.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                <span className="small msg-body">{m.channel === 'email' && m.subject ? `${m.subject}: ` : ''}{m.body}</span>
                {m.status === 'failed' && m.error && <span className="error small">{m.error}</span>}
              </span>
              <span className={`badge msg-${m.status}`}>{STATUS_TEXT[m.status]}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
