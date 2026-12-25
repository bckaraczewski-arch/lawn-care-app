import { useState, type FormEvent } from 'react'
import Icon from '../../components/Icon'
import { useAuth } from '../../lib/auth'
import { useCompany } from '../../lib/company'
import { NEEDS, PORTAL_PERMISSIONS, STAFF_PERMISSIONS, defaultPerm, permissionFeatureOn, type Permission } from '../../lib/permissions'
import { ROLE_LABEL } from '../../lib/roles'
import type { CompanyRole } from '../../lib/settings'
import { supabase, type Role } from '../../lib/supabase'
import { SaveBar, Toggle, useSaver } from './parts'

const ORDER: Role[] = ['owner', 'secretary', 'receptionist', 'crew', 'client']
const BASES: Role[] = ['crew', 'receptionist', 'secretary']
const listFor = (base: Role) => (base === 'client' ? PORTAL_PERMISSIONS : STAFF_PERMISSIONS)
const keysFor = (base: Role) => listFor(base).flatMap((g) => g.items.map((i) => i.key))

export default function Roles() {
  const { roles } = useCompany()
  const [open, setOpen] = useState<string | null>(null)
  const sorted = [...roles].sort((a, b) => ORDER.indexOf(a.base) - ORDER.indexOf(b.base) || Number(b.builtin) - Number(a.builtin) || a.name.localeCompare(b.name))

  return (
    <>
      {open === 'new'
        ? <RoleForm onDone={() => setOpen(null)} />
        : <div><button className="accent" onClick={() => setOpen('new')}><Icon name="plus" size={18} strokeWidth={2.25} /> Add role</button></div>}
      <ul className="rows">
        {sorted.map((r) => open === r.id ? <li key={r.id}><RoleForm role={r} onDone={() => setOpen(null)} /></li> : (
          <li key={r.id} className="item">
            <span className="main">
              <strong>{r.name}</strong>
              <span className="muted small">{summary(r)}</span>
            </span>
            <button className="link" onClick={() => setOpen(r.id)} aria-label={`Edit ${r.name}`}>Edit</button>
          </li>
        ))}
      </ul>
      <p className="muted small">Give someone a role from their row on the team page.</p>
    </>
  )
}

function summary(r: CompanyRole) {
  if (r.base === 'owner') return 'Can do everything'
  const keys = keysFor(r.base)
  const on = keys.filter((k) => r.permissions[k] ?? defaultPerm(r.base, k)).length
  return `${on} of ${keys.length} permissions on${r.builtin ? '' : `, home screen of ${ROLE_LABEL[r.base].toLowerCase()}`}`
}

function RoleForm({ role, onDone }: { role?: CompanyRole; onDone: () => void }) {
  const { refresh } = useAuth()
  const { companyId, settings, roleLabel } = useCompany()
  const [name, setName] = useState(role?.name ?? '')
  const [base, setBase] = useState<Role>(role?.base ?? 'crew')
  const [perms, setPerms] = useState<Partial<Record<Permission, boolean>>>(role?.permissions ?? {})
  const saver = useSaver()
  const on = (k: Permission) => perms[k] ?? defaultPerm(base, k)

  function toggle(k: Permission, value: boolean) {
    const next = { ...perms, [k]: value }
    // Turning something on turns on what it relies on; turning that off turns this off too.
    if (value) for (let need = NEEDS[k]; need; need = NEEDS[need]) next[need] = true
    const dropChildren = (parent: Permission) => {
      for (const child of Object.keys(NEEDS) as Permission[]) if (NEEDS[child] === parent) {
        next[child] = false
        dropChildren(child)
      }
    }
    if (!value) dropChildren(k)
    setPerms(next)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const permissions = base === 'owner' ? {} : Object.fromEntries(keysFor(base).map((k) => [k, on(k)]))
    const ok = await saver.run(async () => {
      const { error } = role
        ? await supabase.from('company_roles').update({ name: name.trim(), permissions }).eq('id', role.id)
        : await supabase.from('company_roles').insert({ company_id: companyId, name: name.trim(), base, permissions })
      if (!error) await refresh()
      return error?.message
    })
    if (ok) onDone()
  }

  async function remove() {
    if (!role) return
    const ok = await saver.run(async () => {
      const { error } = await supabase.from('company_roles').delete().eq('id', role.id)
      if (!error) await refresh()
      return error?.message
    })
    if (ok) onDone()
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>{role ? `Edit ${role.name}` : 'New role'}</h2>
      <div className="grid2">
        <label>Role name<input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Foreman" /></label>
        {!role && (
          <label>Home screen
            <select value={base} onChange={(e) => { setBase(e.target.value as Role); setPerms({}) }}>
              {BASES.map((b) => <option key={b} value={b}>Same as {roleLabel(b).toLowerCase()}</option>)}
            </select>
          </label>
        )}
      </div>
      {base === 'owner' ? <p className="muted">Owners can always do everything, so nobody gets locked out. You can still rename the role.</p> : listFor(base).map((g) => (
        <div key={g.group}>
          <h3>{g.group}</h3>
          <div className="toggles">
            {g.items.map((i) => {
              const available = permissionFeatureOn(settings, i.key)
              return <Toggle key={i.key} name={i.name} help={available ? i.help : 'This feature is turned off under Features.'} on={available && on(i.key)} disabled={!available} onChange={(v) => toggle(i.key, v)} />
            })}
          </div>
        </div>
      ))}
      {role && !role.builtin && <p className="muted small">Removing this role moves its people back to {roleLabel(role.base).toLowerCase()}.</p>}
      <SaveBar saver={saver} label={role ? 'Save' : 'Add role'}>
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
        {role && !role.builtin && <button type="button" className="link danger push" onClick={remove}>Remove role</button>}
      </SaveBar>
    </form>
  )
}
