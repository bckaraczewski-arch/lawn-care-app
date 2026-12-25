export type Frequency = 'weekly' | 'biweekly' | 'every4weeks' | 'monthly' | 'custom'
export type JobStatus = 'scheduled' | 'in_progress' | 'done' | 'skipped' | 'canceled'

export interface Client {
  id: string
  company_id: string
  name: string
  phone: string | null
  email: string | null
  notes: string
  sms_opt_in: boolean
  archived: boolean
}

export interface Property {
  id: string
  company_id: string
  client_id: string
  address: string
  city: string
  state: string
  zip: string
  gate_code: string
  notes: string
}

export interface Service {
  id: string
  name: string
  default_price: number
  default_minutes: number
  active: boolean
  description: string
  color: string | null
  sort_order: number
  client_visible: boolean
}

export interface Team {
  id: string
  name: string
  color: string
  team_members: { user_id: string }[]
}

/** Who does the work: one person, one team, or nobody yet. */
export interface Assignee {
  crew_user_id: string | null
  team_id: string | null
}

export interface CustomField {
  id: string
  entity: 'client' | 'property' | 'job'
  label: string
  kind: 'text' | 'number' | 'date' | 'choice' | 'yesno'
  options: string[]
  crew_can_see: boolean
  sort_order: number
}
export interface CustomValue { field_id: string; value: string }

export interface Plan {
  id: string
  property_id: string
  service_id: string
  crew_user_id: string | null
  team_id: string | null
  frequency: Frequency
  interval_days: number | null
  start_date: string
  end_date: string | null
  price: number
  notes: string
  active: boolean
}

export interface Job {
  id: string
  company_id: string
  property_id: string
  service_id: string
  plan_id: string | null
  scheduled_date: string
  route_order: number
  crew_user_id: string | null
  team_id: string | null
  status: JobStatus
  price: number
  notes: string
  crew_notes: string
  started_at: string | null
  completed_at: string | null
  created_at: string
}

/** A job with the joined rows the screens show. */
export interface JobRow extends Job {
  services: { name: string; color: string | null } | null
  properties: (Pick<Property, 'address' | 'city' | 'gate_code' | 'notes'> & { clients: Pick<Client, 'id' | 'name' | 'phone' | 'sms_opt_in'> | null }) | null
}

export const JOB_SELECT =
  '*, services(name, color), properties(address, city, gate_code, notes, clients(id, name, phone, sms_opt_in))'

/** Answers to the owner's custom fields, as shown on a crew member's stop. */
export interface NamedAnswer { value: string; custom_fields: { label: string } | null }
export type CrewJobRow = JobRow & {
  teams: { name: string } | null
  custom_values?: NamedAnswer[]
  properties: (NonNullable<JobRow['properties']> & {
    custom_values?: NamedAnswer[]
    clients: (NonNullable<NonNullable<JobRow['properties']>['clients']> & { custom_values?: NamedAnswer[] }) | null
  }) | null
}
const ANSWERS = 'custom_values(value, custom_fields(label))'
export const CREW_JOB_SELECT =
  `*, services(name, color), teams(name), ${ANSWERS}, properties(address, city, gate_code, notes, ${ANSWERS}, clients(id, name, phone, sms_opt_in, ${ANSWERS}))`

export interface Member {
  user_id: string
  full_name: string
  role: import('./supabase').Role
  custom_role_id: string | null
}

export const FREQUENCY_LABEL: Record<Exclude<Frequency, 'custom'>, string> = {
  weekly: 'Every week',
  biweekly: 'Every 2 weeks',
  every4weeks: 'Every 4 weeks',
  monthly: 'Every month',
}

export const STATUS_LABEL: Record<JobStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  done: 'Done',
  skipped: 'Skipped',
  canceled: 'Canceled',
}
