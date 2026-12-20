export type RequestKind = 'new_service' | 'reschedule' | 'skip' | 'other'
export type RequestStatus = 'open' | 'done' | 'declined'

export interface ServiceRequest {
  id: string
  company_id: string
  client_id: string
  property_id: string | null
  job_id: string | null
  kind: RequestKind
  service_id: string | null
  preferred_date: string | null
  details: string
  status: RequestStatus
  created_at: string
}

export const REQUEST_LABEL: Record<RequestKind, string> = {
  new_service: 'New service',
  reschedule: 'Reschedule a visit',
  skip: 'Skip a visit',
  other: 'Something else',
}
