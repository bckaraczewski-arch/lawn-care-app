import type { ReactNode } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import Icon, { type IconName } from '../../components/Icon'
import { useCompany } from '../../lib/company'
import { DEFAULT_ACCENT, isHex } from '../../lib/theme'
import Billing from './Billing'
import Business from './Business'
import Features from './Features'
import Fields from './Fields'
import HomeScreens from './HomeScreens'
import Look from './Look'
import Messages from './Messages'
import Roles from './Roles'
import Scheduling from './Scheduling'
import Services from './Services'
import StopsMapSettings from './StopsMap'
import Wording from './Wording'

interface Section { id: string; name: string; help: string; icon: IconName; show: boolean; page?: ReactNode; to?: string }

/** Where owners shape the app. Staff only see the parts their role lets them edit. */
export default function Settings() {
  const { section } = useParams()
  const { role, isOwner, can, feature, settings } = useCompany()

  const groups: { name: string; items: Section[] }[] = [
    { name: 'Your company', items: [
      { id: 'business', name: 'Business details', help: 'Name, phone, time zone', icon: 'home', show: isOwner, page: <Business /> },
      { id: 'services', name: 'Services', help: 'What you offer, prices and times', icon: 'leaf', show: can('manage_services'), page: <Services /> },
      { id: 'teams', name: 'Teams and people', help: 'Group your crew, set each person’s role', icon: 'users', show: isOwner || (can('manage_teams') && feature('teams')), to: '/team' },
      { id: 'roles', name: 'Roles and permissions', help: 'What each role can see and do', icon: 'team', show: isOwner, page: <Roles /> },
    ] },
    { name: 'Your app', items: [
      { id: 'look', name: 'Look', help: 'App name, logo and color', icon: 'brush', show: isOwner, page: <Look /> },
      { id: 'features', name: 'Features', help: 'Turn parts of the app on or off', icon: 'toggle', show: isOwner, page: <Features /> },
      { id: 'home-screens', name: 'Home screens', help: 'What shows first, and in what order', icon: 'list', show: isOwner, page: <HomeScreens /> },
      { id: 'map', name: 'Stops map', help: 'Open in 3D or flat', icon: 'map', show: role === 'owner' || role === 'secretary', page: <StopsMapSettings /> },
      { id: 'wording', name: 'Wording', help: 'Rename menu items and job statuses', icon: 'text', show: isOwner, page: <Wording /> },
    ] },
    { name: 'How you work', items: [
      { id: 'fields', name: 'Custom fields', help: 'Extra details on clients, properties and jobs', icon: 'plus', show: isOwner, page: <Fields /> },
      { id: 'scheduling', name: 'Scheduling', help: 'Repeat choices, week start, skip reasons', icon: 'calendar', show: isOwner, page: <Scheduling /> },
      { id: 'billing', name: 'Quotes and invoices', help: 'Tax, due dates, numbers and how to pay', icon: 'receipt', show: isOwner && feature('billing'), page: <Billing /> },
      { id: 'messages', name: 'Client messages', help: 'Reminders, templates and saved replies', icon: 'message', show: can('edit_templates'), page: <Messages /> },
    ] },
  ]

  if (section) {
    const found = groups.flatMap((g) => g.items).find((s) => s.id === section)
    if (!found?.show || !found.page) return <Navigate to="/settings" replace />
    return (
      <div className="page">
        <Link to="/settings" className="back"><Icon name="chevronLeft" size={18} /> Settings</Link>
        <div><h1>{found.name}</h1><p className="muted">{found.help}</p></div>
        {found.page}
      </div>
    )
  }

  const shown = groups.map((g) => ({ ...g, items: g.items.filter((i) => i.show) })).filter((g) => g.items.length)
  if (!shown.length) return <Navigate to="/" replace />
  return (
    <div className="page">
      <h1>Settings</h1>
      {shown.map((g) => (
        <section key={g.name} className="settings-group">
          <h2>{g.name}</h2>
          <ul className="rows">
            {g.items.map((s) => (
              <li key={s.id}>
                <Link className="item" to={s.to ?? `/settings/${s.id}`}>
                  <span className="avatar"><Icon name={s.icon} size={19} /></span>
                  <span className="main"><strong>{s.name}</strong><span className="muted small">{s.help}</span></span>
                  {s.id === 'look' && <span className="swatch" style={{ background: isHex(settings.accent) ? settings.accent : DEFAULT_ACCENT }} />}
                  <Icon name="chevronRight" size={18} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
