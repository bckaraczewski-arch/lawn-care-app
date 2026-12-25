import type { Role } from './supabase'

/** Standard names. Owners can rename them, so screens use useCompany().roleLabel instead. */
export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  secretary: 'Secretary',
  receptionist: 'Receptionist',
  crew: 'Crew member',
  client: 'Client',
}
