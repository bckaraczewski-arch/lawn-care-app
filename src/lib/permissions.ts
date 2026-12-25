import type { CompanySettings, Feature } from './settings'
import type { Role } from './supabase'

// Keep the names and defaults in step with has_perm() and default_perm() in
// supabase/migrations/0009_quotes_invoices.sql. The database is what enforces them, except the
// two marked "screens only": see_prices and view_team decide what is shown.
export type Permission =
  | 'view_schedule' | 'manage_schedule' | 'view_clients' | 'manage_clients' | 'message_clients' | 'handle_requests'
  | 'see_prices' | 'change_prices' | 'manage_services' | 'manage_teams' | 'view_team' | 'invite_people' | 'edit_templates'
  | 'add_photos' | 'text_clients' | 'skip_jobs'
  | 'view_billing' | 'manage_billing'
  | 'portal_requests' | 'portal_messages' | 'portal_photos' | 'portal_billing'

interface Item { key: Permission; name: string; help?: string }

export const STAFF_PERMISSIONS: { group: string; items: Item[] }[] = [
  { group: 'Schedule', items: [
    { key: 'view_schedule', name: 'See the whole schedule', help: 'Off: they only see jobs assigned to them.' },
    { key: 'manage_schedule', name: 'Book, move and assign jobs' },
  ] },
  { group: 'Clients', items: [
    { key: 'view_clients', name: 'Open the client list', help: 'Off: they still see clients on their own jobs.' },
    { key: 'manage_clients', name: 'Add and edit clients and properties' },
    { key: 'message_clients', name: 'Read and send client messages' },
    { key: 'handle_requests', name: 'Handle client requests' },
  ] },
  { group: 'Money', items: [
    { key: 'see_prices', name: 'See prices and earnings', help: 'Hides amounts on their screens.' },
    { key: 'change_prices', name: 'Change prices', help: 'Off: new jobs use the standard price.' },
    { key: 'view_billing', name: 'See quotes and invoices' },
    { key: 'manage_billing', name: 'Send quotes and invoices, record payments' },
  ] },
  { group: 'In the field', items: [
    { key: 'add_photos', name: 'Add job photos' },
    { key: 'text_clients', name: 'Text clients from a job' },
    { key: 'skip_jobs', name: 'Skip a job' },
  ] },
  { group: 'Running the company', items: [
    { key: 'manage_services', name: 'Edit services' },
    { key: 'view_team', name: 'Open the team page' },
    { key: 'manage_teams', name: 'Create and edit teams' },
    { key: 'invite_people', name: 'Invite crew, receptionists and clients' },
    { key: 'edit_templates', name: 'Edit message templates' },
  ] },
]

export const PORTAL_PERMISSIONS: typeof STAFF_PERMISSIONS = [
  { group: 'Client portal', items: [
    { key: 'portal_requests', name: 'Send requests' },
    { key: 'portal_messages', name: 'Send messages' },
    { key: 'portal_photos', name: 'See photos of their visits' },
    { key: 'portal_billing', name: 'See invoices and answer quotes' },
  ] },
]

const DESK: Permission[] = ['view_schedule', 'manage_schedule', 'view_clients', 'manage_clients', 'message_clients', 'handle_requests', 'add_photos', 'text_clients', 'skip_jobs']
const CREW: Permission[] = ['view_clients', 'view_team', 'add_photos', 'text_clients', 'skip_jobs']

export function defaultPerm(role: Role, p: Permission): boolean {
  const portal = p.startsWith('portal_')
  if (role === 'client') return portal
  if (portal) return false
  return role === 'owner' || role === 'secretary' || (role === 'receptionist' ? DESK : CREW).includes(p)
}

const FEATURE_OF: Partial<Record<Permission, Feature>> = {
  handle_requests: 'requests', portal_requests: 'requests', portal_messages: 'messages',
  add_photos: 'photos', portal_photos: 'photos', text_clients: 'texting', see_prices: 'prices', manage_teams: 'teams',
  view_billing: 'billing', manage_billing: 'billing', portal_billing: 'billing',
}

export const featureOn = (s: CompanySettings, f: Feature) => s.features?.[f] !== false
export function permissionFeatureOn(s: CompanySettings, p: Permission) {
  const f = FEATURE_OF[p]
  return !f || featureOn(s, f)
}

/** These only make sense together: booking needs the schedule on screen, and so on. */
export const NEEDS: Partial<Record<Permission, Permission>> = {
  manage_schedule: 'view_schedule', manage_clients: 'view_clients', message_clients: 'view_clients', change_prices: 'see_prices', manage_teams: 'view_team', invite_people: 'view_team',
  view_billing: 'see_prices', manage_billing: 'view_billing',
}
