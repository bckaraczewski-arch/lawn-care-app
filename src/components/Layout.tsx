import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { db, startSync } from '../lib/offline'
import { useOnline } from '../lib/useOnline'

export default function Layout() {
  const { active, memberships, setActiveCompany, signOut } = useAuth()
  const online = useOnline()
  const isOwner = active?.role === 'owner'
  const pending = useLiveQuery(async () => (await db.outbox.count()) + (await db.photos.count()), [], 0)

  useEffect(() => startSync(), [])

  return (
    <div className="shell">
      <header className="topbar">
        {memberships.length > 1 ? (
          <select value={active?.company_id} onChange={(e) => setActiveCompany(e.target.value)} aria-label="Company">
            {memberships.map((m) => (
              <option key={m.company_id} value={m.company_id}>{m.companies?.name}</option>
            ))}
          </select>
        ) : (
          <strong>{active?.companies?.name}</strong>
        )}
        <span className={`status ${online ? 'on' : 'off'}`}>{online ? 'Online' : 'Offline'}</span>
        {pending > 0 && <span className="status off" title="Changes saved on this phone, waiting to send">{pending} to sync</span>}
        {isOwner && <Link className="toplink" to="/settings">Settings</Link>}
        <button className="link" onClick={signOut}>Sign out</button>
      </header>
      <main>
        <Outlet />
      </main>
      <nav className="bottomnav">
        <NavLink to="/" end>{isOwner ? 'Home' : 'Today'}</NavLink>
        {isOwner && <NavLink to="/schedule">Schedule</NavLink>}
        <NavLink to="/clients">Clients</NavLink>
        <NavLink to="/team">Team</NavLink>
      </nav>
    </div>
  )
}
