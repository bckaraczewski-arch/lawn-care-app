import { useState } from 'react'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import type { Client } from '../lib/types'
import Icon from './Icon'

/** Creates a client portal invite link and opens the share sheet / texting app. */
export default function PortalInvite({ client }: { client: Client }) {
  const { active, session } = useAuth()
  const [status, setStatus] = useState<string | null>(null)

  async function invite() {
    setStatus(null)
    const { data, error } = await supabase.from('invites')
      .insert({ company_id: active!.company_id, created_by: session!.user.id, role: 'client', client_id: client.id, label: client.name })
      .select('token').single()
    if (error) return setStatus(error.message)
    const url = `${window.location.origin}${import.meta.env.BASE_URL}invite/${data.token}`
    const text = `Hi ${client.name.split(' ')[0]}, see your upcoming visits and message ${active?.companies?.name} here: ${url}`
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Your lawn care portal', text, url })
        return setStatus('Invite shared.')
      } catch { /* fall back to copy */ }
    }
    await navigator.clipboard.writeText(url)
    setStatus('Invite link copied. Paste it in a text or email to the client.')
  }

  return (
    <div className="row" style={{ marginTop: '0.75rem' }}>
      <button className="secondary" onClick={invite}><Icon name="send" size={16} /> Invite to client portal</button>
      {status && <span className="muted small">{status}</span>}
    </div>
  )
}
