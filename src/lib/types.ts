export type Frequency = 'weekly' | 'biweekly' | 'every4weeks' | 'monthly'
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
}

export interface Plan {
  id: string
  property_id: string
  service_id: string
  crew_user_id: string | null
  frequency: Frequency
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
  status: JobStatus
  price: number
  notes: string
  crew_notes: string
  started_at: string | null
  completed_at: string | null
}

/** A job with the joined rows the screens show. */
export interface JobRow extends Job {
  services: { name: string } | null
  properties: (Pick<Property, 'address' | 'city' | 'gate_code' | 'notes'> & { clients: Pick<Client, 'id' | 'name' | 'phone'> | null }) | null
}

export const JOB_SELECT =
  '*, services(name), properties(address, city, gate_code, notes, clients(id, name, phone))'

export interface Member {
  user_id: string
  full_name: string
  role: import('./supabase').Role
}

export const FREQUENCY_LABEL: Record<Frequency, string> = {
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
