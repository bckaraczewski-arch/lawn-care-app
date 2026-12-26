import type { Role } from './supabase'
import type { Permission } from './permissions'
import type { JobStatus } from './types'

/** A standard role's name and permission changes, or a role the owner made up. */
export interface CompanyRole {
  id: string
  name: string
  /** Decides which home screen the role gets. */
  base: Role
  builtin: boolean
  permissions: Partial<Record<Permission, boolean>>
}

export type Feature = 'requests' | 'messages' | 'photos' | 'texting' | 'prices' | 'recurring' | 'teams' | 'billing'
export type MenuKey = 'home' | 'schedule' | 'clients' | 'requests' | 'team' | 'billing'
export type HomeKind = 'office' | 'desk' | 'portal'

/** What new quotes and invoices start with. The database reads the two starting numbers. */
export interface BillingDefaults {
  tax_rate?: number
  due_days?: number
  valid_days?: number
  invoice_note?: string
  quote_note?: string
  invoice_start?: number
  quote_start?: number
}

/** Everything an owner can change about how their app looks and works. Unset means "use the default". */
export interface CompanySettings {
  app_name?: string
  accent?: string
  /** Small PNG data URL, resized in the browser before saving. */
  logo?: string
  features?: Partial<Record<Feature, boolean>>
  menu?: Partial<Record<MenuKey, string>>
  statuses?: Partial<Record<JobStatus, string>>
  /** Home screen sections, in order. Sections left out are hidden. */
  home?: Partial<Record<HomeKind, string[]>>
  /** 0 = Sunday, 1 = Monday */
  week_start?: number
  /** Repeat choices beyond the standard four. */
  repeats?: { name: string; days: number }[]
  hidden_repeats?: string[]
  skip_reasons?: string[]
  quick_replies?: { name: string; body: string }[]
  billing?: BillingDefaults
}

export const FEATURES: { key: Feature; name: string; help: string }[] = [
  { key: 'requests', name: 'Client requests', help: 'Clients ask for new services or changes from their portal, and the office gets an inbox.' },
  { key: 'messages', name: 'Portal messages', help: 'Clients and the office write to each other inside the app.' },
  { key: 'photos', name: 'Job photos', help: 'Crews add before and after photos, and clients see them.' },
  { key: 'texting', name: 'Texting clients', help: 'Crews text “on my way” and “all done” from their phone.' },
  { key: 'recurring', name: 'Recurring services', help: 'Repeat visits on a schedule, such as mowing every week.' },
  { key: 'teams', name: 'Teams', help: 'Group people so a job can go to a whole team.' },
  { key: 'billing', name: 'Quotes and invoices', help: 'Send quotes and invoices, record payments, and let clients see them in their portal.' },
  { key: 'prices', name: 'Prices and earnings', help: 'Show dollar amounts on jobs, services and the home screen.' },
]

export const MENU: { key: MenuKey; name: string }[] = [
  { key: 'home', name: 'Home' },
  { key: 'schedule', name: 'Schedule' },
  { key: 'clients', name: 'Clients' },
  { key: 'billing', name: 'Billing' },
  { key: 'requests', name: 'Requests' },
  { key: 'team', name: 'Team' },
]

export const HOME_SECTIONS: Record<HomeKind, { id: string; name: string }[]> = {
  office: [
    { id: 'hero', name: 'Last 7 days' },
    { id: 'map', name: 'Stops map' },
    { id: 'stats', name: 'Today’s numbers' },
    { id: 'billing', name: 'Money owed to you' },
    { id: 'crews', name: 'Crews and teams' },
    { id: 'jobs', name: 'Today’s jobs' },
  ],
  desk: [
    { id: 'stats', name: 'Today’s numbers' },
    { id: 'inbox', name: 'Requests and messages' },
    { id: 'unassigned', name: 'Jobs without a crew' },
    { id: 'jobs', name: 'Today’s visits' },
  ],
  portal: [
    { id: 'billing', name: 'Quotes to answer and unpaid invoices' },
    { id: 'next', name: 'Next visit' },
    { id: 'last', name: 'Last visit and photos' },
    { id: 'upcoming', name: 'Coming up' },
  ],
}

export function homeSections(s: CompanySettings, kind: HomeKind): string[] {
  const all = HOME_SECTIONS[kind].map((x) => x.id)
  return s.home?.[kind]?.filter((id) => all.includes(id)) ?? all
}
