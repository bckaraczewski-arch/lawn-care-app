import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { supabase, type Role } from '../lib/supabase'

interface Member { user_id: string; full_name: string; role: Role }
interface Invite { id: string; token: string; label: string; role: Role; expires_at: string; accepted_at: string | null }

export default function Team() {
  const { active, session } = useAuth()
  const [members, setMembers] = useState<Member[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [label, setLabel] = useState('')
  const [role, setRole] = useState<Role>('crew')
  const [copied, setCopied] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isOwner = active?.role === 'owner'
  const companyId = active?.company_id

  const load = useCallback(async () => {
    if (!companyId) return
    const m = await supabase.from('memberships').select('user_id, full_name, role').eq('company_id', companyId).order('created_at')
    setMembers((m.data as Member[]) ?? [])
    if (isOwner) {
      const i = await supabase
        .from('invites')
        .select('id, token, label, role, expires_at, accepted_at')
        .eq('company_id', companyId)
        .is('accepted_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
      setInvites((i.data as Invite[]) ?? [])
    }
  }, [companyId, isOwner])

  useEffect(() => {
    void load()
  }, [load])

  const linkFor = (token: string) => `${window.location.origin}${import.meta.env.BASE_URL}invite/${token}`

  async function share(inv: Invite) {
    const url = linkFor(inv.token)
    const text = `You're invited to join ${active?.companies?.name} on our job app: ${url}`
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Join our crew', text, url })
        return
      } catch {
        /* fall back to copy */
      }
    }
    await navigator.clipboard.writeText(url)
    setCopied(inv.id)
  }

  async function createInvite(e: FormEvent) {
    e.preventDefault()
    if (!companyId || !session) return
    setError(null)
    const { error } = await supabase
      .from('invites')
      .insert({ company_id: companyId, label: label.trim(), role, created_by: session.user.id })
    if (error) setError(error.message)
    else {
      setLabel('')
      await load()
    }
  }

  async function revoke(id: string) {
    await supabase.from('invites').delete().eq('id', id)
    await load()
  }

  async function removeMember(userId: string) {
    if (!companyId) return
    await supabase.from('memberships').delete().eq('company_id', companyId).eq('user_id', userId)
    await load()
  }

  return (
    <div className="page">
      <h1>Team</h1>
      <section className="card">
        <h2>Members</h2>
        <ul className="list">
          {members.map((m) => (
            <li key={m.user_id}>
              <span>
                {m.full_name || 'Unnamed'} <span className="badge">{m.role}</span>
              </span>
              {isOwner && m.user_id !== session?.user.id && (
                <button className="link danger" onClick={() => removeMember(m.user_id)}>Remove</button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {isOwner && (
        <section className="card">
          <h2>Invite someone</h2>
          <form className="row" onSubmit={createInvite}>
            <input placeholder="Name or phone (for your reference)" value={label} onChange={(e) => setLabel(e.target.value)} />
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="crew">Crew</option>
              <option value="owner">Owner</option>
            </select>
            <button>Create invite link</button>
          </form>
          {error && <p className="error">{error}</p>}
          {invites.length > 0 && (
            <ul className="list">
              {invites.map((inv) => (
                <li key={inv.id}>
                  <span>
                    {inv.label || 'Invite'} <span className="badge">{inv.role}</span>
                    <span className="muted small"> expires {new Date(inv.expires_at).toLocaleDateString()}</span>
                  </span>
                  <span className="row">
                    <button className="link" onClick={() => share(inv)}>{copied === inv.id ? 'Copied' : 'Share link'}</button>
                    <button className="link danger" onClick={() => revoke(inv.id)}>Revoke</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
