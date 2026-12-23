import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { DEMO_ACCOUNTS, DEMO_MODE, signInAsDemo } from '../lib/demo'
import { db, startSync } from '../lib/offline'
import { useOnline } from '../lib/useOnline'
import { initials } from '../lib/names'
import { ROLE_LABEL, isManager, isStaff } from '../lib/roles'
import { supabase, type Role } from '../lib/supabase'
import Brand from './Brand'
import Icon, { type IconName } from './Icon'
import Ready from './Ready'
import Sheet from './Sheet'

type NavItem = { to: string; label: string; icon: IconName; end?: boolean }
/** The orange button in the middle of the phone tab bar: the one thing each role adds most. Crew have none. */
const ACTION: Partial<Record<Role, { to: string; label: string }>> = {
  owner: { to: '/schedule?new=1', label: 'New job' },
  secretary: { to: '/schedule?new=1', label: 'New job' },
  receptionist: { to: '/schedule?new=1', label: 'Book job' },
  client: { to: '/request', label: 'Request service' },
}
const NAV: Record<Role, NavItem[]> = {
  owner: [
    { to: '/', label: 'Home', icon: 'home', end: true },
    { to: '/schedule', label: 'Schedule', icon: 'calendar' },
    { to: '/clients', label: 'Clients', icon: 'users' },
    { to: '/requests', label: 'Requests', icon: 'inbox' },
    { to: '/team', label: 'Team', icon: 'team' },
  ],
  secretary: [
    { to: '/', label: 'Home', icon: 'home', end: true },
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

/** Open requests plus unread portal messages, for the header bell. Checked again on every page change. */
function useInboxCount(companyId: string | undefined, enabled: boolean, path: string) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!companyId || !enabled) return
    let live = true
    void Promise.all([
      supabase.from('service_requests').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('status', 'open'),
      supabase.from('messages').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('direction', 'in').is('read_at', null),
    ]).then(([r, m]) => live && setCount((r.count ?? 0) + (m.count ?? 0)))
    return () => {
      live = false
    }
  }, [companyId, enabled, path])
  return enabled ? count : 0
}

export default function Layout() {
  const { active, memberships, setActiveCompany, signOut } = useAuth()
  const online = useOnline()
  const pending = useLiveQuery(async () => (await db.outbox.count()) + (await db.photos.count()), [], 0)
  const [menu, setMenu] = useState(false)
  const closeMenu = useCallback(() => setMenu(false), [])

  const navigate = useNavigate()
  const navType = useNavigationType()
  const { pathname } = useLocation()
  useEffect(() => startSync(), [])

  const role: Role = active?.role ?? 'crew'
  const links = NAV[role]
  const action = ACTION[role]
  const inbox = useInboxCount(active?.company_id, isStaff(role), pathname)

  // Pages slide in from the side their tab sits on; opening a detail page counts as moving forward.
  const order = (path: string) => {
    const i = links.findLastIndex((l) => path === l.to || (l.to !== '/' && path.startsWith(l.to)))
    return (i < 0 ? links.length : i) + (path.split('/').length > 2 ? 0.5 : 0)
  }
  const [view, setView] = useState({ path: pathname, dir: '' })
  if (view.path !== pathname) setView({ path: pathname, dir: order(pathname) >= order(view.path) ? 'next' : 'prev' })
  useEffect(() => {
    if (navType !== 'POP') window.scrollTo(0, 0)
  }, [pathname, navType])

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
      <span>Demo: view as</span>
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

  const name = active?.full_name || 'You'
  const company = active?.companies?.name
  const tabs = links.filter((l) => l.to !== action?.to && !(isManager(role) && l.to === '/requests'))
  const tab = (l: NavItem) => (
    <NavLink key={l.to} to={l.to} end={l.end}>
      <Icon name={l.icon} size={23} />
      {l.label}
    </NavLink>
  )

  return (
    <div className="app">
      <Ready />
      <aside className="sidebar">
        <Brand />
        <div className="who">
          <span className="avatar">{initials(name)}</span>
          <span><strong>{name}</strong><span className="muted small">{ROLE_LABEL[role]}{!companyPicker && `, ${company}`}</span></span>
        </div>
        {companyPicker}
        {action && <button className="accent" onClick={() => navigate(action.to)}><Icon name="plus" size={18} strokeWidth={2.25} /> {action.label}</button>}
        <nav aria-label="Main">
          {links.filter((l) => l.to !== action?.to).map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              <Icon name={l.icon} size={20} />
              {l.label}
              {l.to === '/requests' && inbox > 0 && <span className="badge">{inbox}</span>}
            </NavLink>
          ))}
          {role === 'owner' && (
            <NavLink to="/settings">
              <Icon name="settings" size={20} />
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
          <button className="me" onClick={() => setMenu(true)} aria-haspopup="dialog">
            <span className="avatar">{initials(name)}</span>
            <span>
              <strong>Hello, {name.split(' ')[0]}</strong>
              <small className={syncLabel === 'Synced' ? '' : 'warn'}>{syncLabel === 'Synced' ? company : syncLabel}</small>
            </span>
          </button>
          {rolePicker}
          {isStaff(role) && (
            <Link to="/requests" className="bell" aria-label={inbox ? `Requests and messages, ${inbox} new` : 'Requests and messages'}>
              <Icon name="bell" size={23} />
              {inbox > 0 && <span className="count-dot">{inbox > 99 ? '99+' : inbox}</span>}
            </Link>
          )}
        </header>
        <main>
          <div key={pathname} className={`view ${view.dir}`}>
            <Outlet />
          </div>
        </main>
        <nav className="tabbar" aria-label="Main">
          {tabs.slice(0, 2).map(tab)}
          {action && (
            <Link to={action.to} className="fab" aria-label={action.label}><Icon name="plus" size={26} strokeWidth={2.25} /></Link>
          )}
          {tabs.slice(2).map(tab)}
          {role === 'client' && (
            <button onClick={() => setMenu(true)} aria-haspopup="dialog"><Icon name="team" size={23} />Account</button>
          )}
        </nav>
      </div>

      {menu && (
        <Sheet onClose={closeMenu}>
          <div className="card form dialog" role="dialog" aria-label="Account">
            <div className="row spread">
              <span className="person">
                <span className="avatar">{initials(name)}</span>
                <span><strong>{name}</strong><span className="muted small">{ROLE_LABEL[role]}, {company}</span></span>
              </span>
              {sync}
            </div>
            {companyPicker}
            <div className="menu" onClick={closeMenu}>
              {isStaff(role) && <Link to="/requests"><Icon name="inbox" /> Requests and messages</Link>}
              {(isManager(role) || role === 'crew') && <Link to="/team"><Icon name="team" /> Team</Link>}
              {role === 'owner' && <Link to="/settings"><Icon name="settings" /> Settings</Link>}
              {!DEMO_MODE && <button onClick={signOut}><Icon name="logout" /> Sign out</button>}
            </div>
            <button className="secondary" onClick={closeMenu}>Close</button>
          </div>
        </Sheet>
      )}
    </div>
  )
}
