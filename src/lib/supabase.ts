import { createClient } from '@supabase/supabase-js'
import type { CompanyRole, CompanySettings } from './settings'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabaseConfigured = Boolean(url && anonKey)

// A placeholder client keeps the app rendering a setup notice instead of crashing
// when .env.local has not been filled in yet.
export const supabase = createClient(
  url ?? 'http://localhost:54321',
  anonKey ?? 'missing-anon-key',
  { auth: { persistSession: true, autoRefreshToken: true } },
)

export type Role = 'owner' | 'secretary' | 'receptionist' | 'crew' | 'client'

export interface Membership {
  company_id: string
  role: Role
  full_name: string
  client_id: string | null
  custom_role_id: string | null
  companies: { id: string; name: string; settings: CompanySettings; company_roles: CompanyRole[] } | null
}
