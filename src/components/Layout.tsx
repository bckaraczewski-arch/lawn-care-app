import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { db, startSync } from '../lib/offline'
import { useOnline } from '../lib/useOnline'
import { APP_NAME } from '../lib/brand'
import Icon, { type IconName } from './Icon'

export default function Layout() {
  const { active, memberships, setActiveCompany, signOut } = useAuth()
  const online = useOnline()
  const isOwner = active?.role === 'owner'
  const pending = useLiveQuery(async () => (await db.outbox.count()) + (await db.photos.count()), [], 0)

  useEffect(() => startSync(), [])

  const links: { to: string; label: string; icon: IconName; end?: boolean }[] = isOwner
    ? [
        { to: '/', label: 'Dashboard', icon: 'home', end: true },
        { to: '/schedule', label: 'Schedule', icon: 'calendar' },
        { to: '/clients', label: 'Clients', icon: 'users' },
        { to: '/team', label: 'Team', icon: 'team' },
      ]
    : [
        { to: '/', label: 'Route', icon: 'route', end: true },
        { to: '/clients', label: 'Clients', icon: 'users' },
        { to: '/team', label: 'Team', icon: 'team' },
      ]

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

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><Icon name="route" size={16} strokeWidth={2.25} /></span>
          {APP_NAME}
        </div>
        {companyPicker ?? <div className="company">{active?.companies?.name}</div>}
        <nav aria-label="Main">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              <Icon name={l.icon} size={19} />
              {l.label}
            </NavLink>
          ))}
          {isOwner && (
            <NavLink to="/settings">
              <Icon name="settings" size={19} />
              Settings
            </NavLink>
          )}
        </nav>
        <div className="foot">
          {sync}
          <button className="link" onClick={signOut}>
            <Icon name="logout" size={18} /> Sign out
          </button>
        </div>
      </aside>

      <div className="content">
        <header className="mobile-top">
          {companyPicker ?? <span className="company">{active?.companies?.name}</span>}
          {sync}
          {isOwner && (
            <Link to="/settings" aria-label="Settings"><Icon name="settings" size={20} /></Link>
          )}
          <button className="link" onClick={signOut} aria-label="Sign out"><Icon name="logout" size={20} /></button>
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
