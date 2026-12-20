import type { Role } from './supabase'

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  secretary: 'Secretary',
  receptionist: 'Receptionist',
  crew: 'Crew member',
  client: 'Client',
}

/** Owner + secretary: run the business, see money, change prices. */
export const isManager = (r?: Role | null) => r === 'owner' || r === 'secretary'
/** Managers + receptionist: clients, schedule, messages, requests. */
export const isStaff = (r?: Role | null) => isManager(r) || r === 'receptionist'

/** Roles a person may invite (matches the database rules). */
export function invitableRoles(r?: Role | null): Role[] {
  if (r === 'owner') return ['crew', 'receptionist', 'secretary', 'owner']
  if (r === 'secretary') return ['crew', 'receptionist']
  return []
}
