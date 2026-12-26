import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useCompany } from '../lib/company'
import { DEMO_ACCOUNTS, DEMO_MODE, signInAsDemo } from '../lib/demo'
import { countRefused, countUnsent, startSync } from '../lib/offline'
import { useOnline } from '../lib/useOnline'
import { initials } from '../lib/names'
import { supabase, type Role } from '../lib/supabase'
import Brand from './Brand'
import Icon, { type IconName } from './Icon'
import Ready from './Ready'
import Sheet from './Sheet'

type NavItem = { to: string; label: string; icon: IconName; end?: boolean }

/** The menu, and the orange button for the one thing this person adds most, from what they are allowed to do. */
function useMenu(): { links: NavItem[]; action?: { to: string; label: string }; inbox: boolean; settings: boolean } {
  const { role, can, menuLabel, isOwner, readsRequests, readsMessages } = useCompany()
  if (role === 'client') {
    const links: NavItem[] = [{ to: '/', label: 'Home', icon: 'home', end: true }, { to: '/visits', label: 'Visits', icon: 'calendar' }]
    if (can('portal_messages')) links.push({ to: '/messages', label: 'Messages', icon: 'message' })
    if (can('portal_billing')) links.push({ to: '/billing', label: 'Billing', icon: 'receipt' })
    if (can('portal_requests')) links.push({ to: '/request', label: 'Request', icon: 'plus' })
    return { links, action: can('portal_requests') ? { to: '/request', label: 'Request service' } : undefined, inbox: false, settings: false }
  }
  const links: NavItem[] = [
    role === 'crew' ? { to: '/', label: 'Route', icon: 'route', end: true }
      : role === 'receptionist' ? { to: '/', label: 'Front desk', icon: 'phone', end: true }
        : { to: '/', label: menuLabel('home'), icon: 'home', end: true },
  ]
  const inbox = readsRequests || readsMessages
  if (can('view_schedule')) links.push({ to: '/schedule', label: menuLabel('schedule'), icon: 'calendar' })
  if (can('view_clients')) links.push({ to: '/clients', label: menuLabel('clients'), icon: 'users' })
  if (can('view_billing')) links.push({ to: '/billing', label: menuLabel('billing'), icon: 'receipt' })
  if (inbox) links.push({ to: '/requests', label: menuLabel('requests'), icon: 'inbox' })
  if (can('view_team')) links.push({ to: '/team', label: menuLabel('team'), icon: 'team' })
  const books = can('view_schedule') && can('manage_schedule')
  return {
    links,
    action: books ? { to: '/schedule?new=1', label: role === 'receptionist' ? 'Book job' : 'New job' } : undefined,
    inbox,
    // Everyone with the stops map on their home screen can choose how it opens.
    settings: isOwner || role === 'secretary' || can('manage_services') || can('edit_templates'),
  }
}

/** Open requests plus unread portal messages, for the header bell. Checked again on every page change. */
function useInboxCount(companyId: string | undefined, requests: boolean, messages: boolean, path: string) {
  const enabled = requests || messages
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!companyId || !enabled) return
    let live = true
    void Promise.all([
      requests ? supabase.from('service_requests').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('status', 'open') : null,
      messages ? supabase.from('messages').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('direction', 'in').is('read_at', null) : null,
    ]).then(([r, m]) => live && setCount((r?.count ?? 0) + (m?.count ?? 0)))
    return () => {
      live = false
    }
  }, [companyId, enabled, requests, messages, path])
  return enabled ? count : 0
}

export default function Layout() {
  const { active, session, memberships, setActiveCompany, signOut } = useAuth()
  const online = useOnline()
  const pending = useLiveQuery(() => countUnsent(session!.user.id), [session!.user.id], 0)
  const refused = useLiveQuery(() => countRefused(session!.user.id), [session!.user.id], 0)
  const [menu, setMenu] = useState(false)
  const closeMenu = useCallback(() => setMenu(false), [])

  const navigate = useNavigate()
  const navType = useNavigationType()
  const { pathname } = useLocation()
  useEffect(() => startSync(), [])

  const { role, roleLabel, settings: app, readsRequests, readsMessages } = useCompany()
  const logo = app.logo?.startsWith('data:image/') ? app.logo : null
  const { links, action, inbox: hasInbox, settings } = useMenu()
  const inbox = useInboxCount(active?.company_id, readsRequests, readsMessages, pathname)
  const myRole = roleLabel(role, active?.custom_role_id)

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

  const syncLabel = !online ? 'Offline' : refused > 0 ? `${refused} not sent` : pending > 0 ? `${pending} to sync` : 'Synced'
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
          <option key={a.role} value={a.role}>{roleLabel(a.role)}</option>
        ))}
      </select>
    </label>
  ) : null

  const name = active?.full_name || 'You'
  const company = active?.companies?.name
  // Four tabs fit beside the orange button. The bell at the top still opens requests, and the
  // account menu holds both of the ones that can drop out.
  let tabs = links.filter((l) => l.to !== action?.to)
  for (const spare of ['/requests', '/team']) if (tabs.length > 4) tabs = tabs.filter((l) => l.to !== spare)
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
          <span><strong>{name}</strong><span className="muted small">{myRole}{!companyPicker && `, ${company}`}</span></span>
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
          {settings && (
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
            {logo ? <img className="brand-logo" src={logo} alt="" /> : <span className="avatar">{initials(name)}</span>}
            <span>
              <strong>Hello, {name.split(' ')[0]}</strong>
              <small className={syncLabel === 'Synced' ? '' : 'warn'}>{syncLabel === 'Synced' ? app.app_name || company : syncLabel}</small>
            </span>
          </button>
          {rolePicker}
          {hasInbox && (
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
                <span><strong>{name}</strong><span className="muted small">{myRole}, {company}</span></span>
              </span>
              {sync}
            </div>
            {companyPicker}
            <div className="menu" onClick={closeMenu}>
              {links.filter((l) => l.to === '/requests' || l.to === '/team').map((l) => <Link key={l.to} to={l.to}><Icon name={l.icon} /> {l.label}</Link>)}
              {settings && <Link to="/settings"><Icon name="settings" /> Settings</Link>}
              {!DEMO_MODE && <button onClick={signOut}><Icon name="logout" /> Sign out</button>}
            </div>
            <button className="secondary" onClick={closeMenu}>Close</button>
          </div>
        </Sheet>
      )}
    </div>
  )
}
