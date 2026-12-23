import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { DEMO_ACCOUNTS, DEMO_MODE, signInAsDemo } from '../lib/demo'
import { db, startSync } from '../lib/offline'
import { useOnline } from '../lib/useOnline'
import { APP_NAME } from '../lib/brand'
import { ROLE_LABEL } from '../lib/roles'
import type { Role } from '../lib/supabase'
import Icon, { type IconName } from './Icon'

type NavItem = { to: string; label: string; icon: IconName; end?: boolean }
const NAV: Record<Role, NavItem[]> = {
  owner: [
    { to: '/', label: 'Dashboard', icon: 'home', end: true },
    { to: '/schedule', label: 'Schedule', icon: 'calendar' },
    { to: '/clients', label: 'Clients', icon: 'users' },
    { to: '/requests', label: 'Requests', icon: 'inbox' },
    { to: '/team', label: 'Team', icon: 'team' },
  ],
  secretary: [
    { to: '/', label: 'Dashboard', icon: 'home', end: true },
    { to: '/schedule', label: 'Schedule', icon: 'calendar' },
    { to: '/clients', label: 'Clients', icon: 'users' },
    { to: '/requests', label: 'Requests', icon: 'inbox' },
    { to: '/team', label: 'Team', icon: 'team' },
  ],
  receptionist: [
    { to: '/', label: 'Front desk', icon: 'phone', end: true },
    { to: '/schedule', label: 'Schedule', icon: 'calendar' },
    { to: '/clients', label: 'Clients', icon: 'users' },
    { to: '/requests', label: 'Requests', icon: 'inbox' },
  ],
  crew: [
    { to: '/', label: 'Route', icon: 'route', end: true },
    { to: '/clients', label: 'Clients', icon: 'users' },
    { to: '/team', label: 'Team', icon: 'team' },
  ],
  client: [
    { to: '/', label: 'Home', icon: 'home', end: true },
    { to: '/visits', label: 'Visits', icon: 'calendar' },
    { to: '/messages', label: 'Messages', icon: 'message' },
    { to: '/request', label: 'Request', icon: 'plus' },
  ],
}

export default function Layout() {
  const { active, memberships, setActiveCompany, signOut } = useAuth()
  const online = useOnline()
  const pending = useLiveQuery(async () => (await db.outbox.count()) + (await db.photos.count()), [], 0)

  const navigate = useNavigate()
  useEffect(() => startSync(), [])

  const role: Role = active?.role ?? 'crew'
  const links = NAV[role]

  const syncLabel = !online ? 'Offline' : pending > 0 ? `${pending} to sync` : 'Synced'
  const sync = (
    <span className={`sync ${online ? '' : 'off'} ${pending > 0 ? 'pending' : ''}`} title={pending > 0 ? 'Changes saved on this device, waiting to send' : undefined}>
      <span className="dot" />
      {syncLabel}
    </span>
  )
  const companyPicker =
    memberships.length > 1 ? (
      <select value={active?.company_id} onChange={(e) => setActiveCompany(e.target.value)} aria-label="Company">
        {memberships.map((m) => (
          <option key={m.company_id} value={m.company_id}>{m.companies?.name}</option>
        ))}
      </select>
    ) : null

  // Demo mode: no login, so "sign out" becomes "view the app as another role".
  const rolePicker = DEMO_MODE ? (
    <label className="demo-role">
      <span>Demo · view as</span>
      <select
        value={role}
        aria-label="View the app as"
        onChange={async (e) => {
          navigate('/', { replace: true })
          await signInAsDemo(e.target.value as Role)
        }}
      >
        {DEMO_ACCOUNTS.map((a) => (
          <option key={a.role} value={a.role}>{ROLE_LABEL[a.role]}</option>
        ))}
      </select>
    </label>
  ) : null

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><Icon name="route" size={16} strokeWidth={2.25} /></span>
          {APP_NAME}
        </div>
        {companyPicker ?? <div className="company">{active?.companies?.name}</div>}
        <div className="role-chip">{active?.full_name || 'You'} · {ROLE_LABEL[role]}</div>
        <nav aria-label="Main">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              <Icon name={l.icon} size={19} />
              {l.label}
            </NavLink>
          ))}
          {role === 'owner' && (
            <NavLink to="/settings">
              <Icon name="settings" size={19} />
              Settings
            </NavLink>
          )}
        </nav>
        <div className="foot">
          {sync}
          {rolePicker ?? (
            <button className="link" onClick={signOut}>
              <Icon name="logout" size={18} /> Sign out
            </button>
          )}
        </div>
      </aside>

      <div className="content">
        <header className="mobile-top">
          {companyPicker ?? <span className="company">{active?.companies?.name}</span>}
          {sync}
          {role === 'owner' && (
            <Link to="/settings" aria-label="Settings"><Icon name="settings" size={20} /></Link>
          )}
          {rolePicker ?? <button className="link" onClick={signOut} aria-label="Sign out"><Icon name="logout" size={20} /></button>}
        </header>
        <main>
          <Outlet />
        </main>
        <nav className="tabbar" aria-label="Main">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              <Icon name={l.icon} size={22} />
              {l.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  )
}
