import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import { useAuth } from '../lib/auth'
import { useCompany } from '../lib/company'
import { initials } from '../lib/names'
import { supabase, type Role } from '../lib/supabase'
import { textOn } from '../lib/theme'
import type { Member, Team as TeamRow } from '../lib/types'
import { ColorPicker, SaveBar, useSaver } from './settings/parts'

interface Invite { id: string; token: string; label: string; role: Role; custom_role_id: string | null; expires_at: string }

/** A role choice is "crew" for a standard role, or "crew:<id>" for one the owner made. */
const roleKey = (role: Role, customId: string | null) => (customId ? `${role}:${customId}` : role)
const parseRole = (key: string) => {
  const [role, custom_role_id = null] = key.split(':') as [Role, string?]
  return { role, custom_role_id }
}

export default function Team() {
  const { active, session, refresh } = useAuth()
  const { companyId, isOwner, can, feature, roles, roleLabel, menuLabel } = useCompany()
  const [members, setMembers] = useState<Member[]>([])
  const [teams, setTeams] = useState<TeamRow[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [label, setLabel] = useState('')
  const [role, setRole] = useState('crew')
  const [copied, setCopied] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const canInvite = can('invite_people')
  const showTeams = feature('teams')
  const canTeams = can('manage_teams')
  const me = session?.user.id

  const load = useCallback(async () => {
    const [m, t, i] = await Promise.all([
      supabase.from('memberships').select('user_id, full_name, role, custom_role_id').eq('company_id', companyId).neq('role', 'client').order('created_at'),
      supabase.from('teams').select('id, name, color, team_members(user_id)').eq('company_id', companyId).order('name'),
      canInvite
        ? supabase.from('invites').select('id, token, label, role, custom_role_id, expires_at').eq('company_id', companyId)
          .is('accepted_at', null).gt('expires_at', new Date().toISOString()).neq('role', 'client').order('created_at', { ascending: false })
        : null,
    ])
    setMembers((m.data as Member[]) ?? [])
    setTeams((t.data as TeamRow[]) ?? [])
    setInvites((i?.data as Invite[]) ?? [])
  }, [companyId, canInvite])

  useEffect(() => {
    void load()
  }, [load])

  // Owners hand out any role. Others invite standard crew and receptionists (matches the database rules).
  const custom = roles.filter((r) => !r.builtin)
  const choices = (['crew', 'receptionist', ...(isOwner ? ['secretary', 'owner'] : [])] as Role[])
    .flatMap((r) => [{ key: r as string, name: roleLabel(r) }, ...(isOwner ? custom.filter((c) => c.base === r).map((c) => ({ key: `${r}:${c.id}`, name: c.name })) : [])])
  const roleOptions = choices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)

  async function share(inv: Invite) {
    const url = `${window.location.origin}${import.meta.env.BASE_URL}invite/${inv.token}`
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
    if (!session) return
    const { error } = await supabase.from('invites').insert({ company_id: companyId, label: label.trim(), ...parseRole(role), created_by: session.user.id })
    setError(error?.message ?? null)
    if (!error) {
      setLabel('')
      await load()
    }
  }

  return (
    <div className="page">
      <h1>{menuLabel('team')}</h1>
      {error && <p className="error" role="alert">{error}</p>}

      {showTeams && (teams.length > 0 || canTeams) && (
        <section className="card">
          <div className="row spread">
            <h2>Teams</h2>
            {canTeams && editing !== 'new-team' && <button className="secondary" onClick={() => setEditing('new-team')}><Icon name="plus" size={18} /> Add team</button>}
          </div>
          {editing === 'new-team' && <TeamForm members={members} onDone={() => { setEditing(null); void load() }} />}
          {teams.length === 0 && editing !== 'new-team' && <p className="muted small" style={{ marginTop: '0.5rem' }}>No teams yet. Make one to send a job to a whole crew at once.</p>}
          <ul className="list">
            {teams.map((t) => editing === t.id ? (
              <li key={t.id} className="block"><TeamForm team={t} members={members} onDone={() => { setEditing(null); void load() }} /></li>
            ) : (
              <li key={t.id}>
                <span className="person">
                  <span className="avatar" style={{ background: t.color, color: textOn(t.color) }}>{initials(t.name)}</span>
                  <span><strong>{t.name}</strong><span className="muted small">{t.team_members.map((x) => members.find((m) => m.user_id === x.user_id)?.full_name).filter(Boolean).join(', ') || 'Nobody yet'}</span></span>
                </span>
                {canTeams && <button className="link" onClick={() => setEditing(t.id)} aria-label={`Edit ${t.name}`}>Edit</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>People</h2>
        <ul className="list">
          {members.map((m) => editing === m.user_id ? (
            <li key={m.user_id} className="block">
              <PersonForm member={m} isMe={m.user_id === me} roleOptions={roleOptions} onDone={async () => { setEditing(null); if (m.user_id === me) await refresh(); void load() }} />
            </li>
          ) : (
            <li key={m.user_id}>
              <span className="person">
                <span className="avatar">{initials(m.full_name)}</span>
                <span><strong>{m.full_name || 'Unnamed'}</strong><span className="muted small">{roleLabel(m.role, m.custom_role_id)}</span></span>
              </span>
              {isOwner && <button className="link" onClick={() => setEditing(m.user_id)} aria-label={`Edit ${m.full_name || 'Unnamed'}`}>Edit</button>}
            </li>
          ))}
        </ul>
      </section>

      {canInvite && (
        <section className="card">
          <h2>Invite someone</h2>
          <p className="muted small">
            Clients are invited from their own page.{isOwner && <> Need a different kind of role? <Link to="/settings/roles">Add one</Link>.</>}
          </p>
          <form className="row" style={{ marginTop: '0.8rem' }} onSubmit={createInvite}>
            <input placeholder="Name or phone (for your reference)" value={label} onChange={(e) => setLabel(e.target.value)} />
            <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">{roleOptions}</select>
            <button>Create invite link</button>
          </form>
          {invites.length > 0 && (
            <ul className="list">
              {invites.map((inv) => (
                <li key={inv.id}>
                  <span>
                    {inv.label || 'Invite'} <span className="badge">{roleLabel(inv.role, inv.custom_role_id)}</span>
                    <span className="muted small"> expires {new Date(inv.expires_at).toLocaleDateString()}</span>
                  </span>
                  <span className="row">
                    <button className="link" onClick={() => share(inv)}>{copied === inv.id ? 'Copied' : 'Share link'}</button>
                    <button className="link danger" onClick={async () => { await supabase.from('invites').delete().eq('id', inv.id); void load() }}>Revoke</button>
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

function TeamForm({ team, members, onDone }: { team?: TeamRow; members: Member[]; onDone: () => void }) {
  const { companyId } = useCompany()
  const [name, setName] = useState(team?.name ?? '')
  const [color, setColor] = useState(team?.color ?? '#3ECF6E')
  const [picked, setPicked] = useState(() => team?.team_members.map((m) => m.user_id) ?? [])
  // Remembered so a second try after a failed member save doesn't create the team again.
  const [savedId, setSavedId] = useState(team?.id ?? null)
  const saver = useSaver()

  async function submit(e: FormEvent) {
    e.preventDefault()
    const ok = await saver.run(async () => {
      const row = { name: name.trim(), color }
      const res = savedId
        ? await supabase.from('teams').update(row).eq('id', savedId).select('id').single()
        : await supabase.from('teams').insert({ ...row, company_id: companyId }).select('id').single()
      if (res.error) return res.error.message
      const id = res.data.id as string
      setSavedId(id)
      const before = team?.team_members.map((m) => m.user_id) ?? []
      const gone = before.filter((u) => !picked.includes(u))
      const added = picked.filter((u) => !before.includes(u))
      if (gone.length) {
        const { error } = await supabase.from('team_members').delete().eq('team_id', id).in('user_id', gone)
        if (error) return error.message
      }
      if (added.length) {
        const { error } = await supabase.from('team_members').upsert(added.map((user_id) => ({ company_id: companyId, team_id: id, user_id })), { ignoreDuplicates: true })
        if (error) return error.message
      }
    })
    if (ok) onDone()
  }

  return (
    <form className="form subcard" onSubmit={submit}>
      <label>Team name<input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="North crew" /></label>
      <div className="field"><span>Color</span><ColorPicker label="Team color" value={color} onChange={setColor} /></div>
      <div className="field">
        <span>Who’s on it</span>
        {members.map((m) => (
          <label key={m.user_id} className="check">
            <input type="checkbox" checked={picked.includes(m.user_id)} onChange={(e) => setPicked(e.target.checked ? [...picked, m.user_id] : picked.filter((u) => u !== m.user_id))} />
            {m.full_name || 'Unnamed'}
          </label>
        ))}
      </div>
      {team && <p className="muted small">Deleting a team leaves its jobs on the schedule without a crew.</p>}
      <SaveBar saver={saver} label={team ? 'Save' : 'Add team'}>
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
        {team && (
          <button type="button" className="link danger push" onClick={async () => {
            if (await saver.run(async () => (await supabase.from('teams').delete().eq('id', team.id)).error?.message)) onDone()
          }}>Delete team</button>
        )}
      </SaveBar>
    </form>
  )
}

function PersonForm({ member, isMe, roleOptions, onDone }: { member: Member; isMe: boolean; roleOptions: React.ReactNode; onDone: () => void }) {
  const { companyId } = useCompany()
  const [name, setName] = useState(member.full_name)
  const [role, setRole] = useState(roleKey(member.role, member.custom_role_id))
  const [confirming, setConfirming] = useState(false)
  const saver = useSaver()
  const mine = () => supabase.from('memberships')

  return (
    <form className="form subcard" onSubmit={async (e) => {
      e.preventDefault()
      const ok = await saver.run(async () =>
        (await mine().update({ full_name: name.trim(), ...parseRole(role) }).eq('company_id', companyId).eq('user_id', member.user_id)).error?.message)
      if (ok) onDone()
    }}>
      <div className="grid2">
        <label>Name<input required value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Role<select value={role} onChange={(e) => setRole(e.target.value)}>{roleOptions}</select></label>
      </div>
      {isMe && !role.startsWith('owner') && <p className="notice">You’re giving up owner access. Only another owner can give it back.</p>}
      {confirming && <p className="notice">{member.full_name || 'This person'} will lose access right away, and their upcoming jobs will need a new crew.</p>}
      <SaveBar saver={saver}>
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
        {!isMe && (
          <button type="button" className="link danger push" onClick={async () => {
            if (!confirming) return setConfirming(true)
            if (await saver.run(async () => (await mine().delete().eq('company_id', companyId).eq('user_id', member.user_id)).error?.message)) onDone()
          }}>{confirming ? 'Yes, remove them' : 'Remove from company'}</button>
        )}
      </SaveBar>
    </form>
  )
}
