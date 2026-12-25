import { createClient, type Session } from '@supabase/supabase-js'
import type { CompanyRole, CompanySettings } from './settings'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** True in the no-login demo build. See src/lib/demo.ts. */
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true'

// The demo and the real app are served from the same address, so each keeps its own login on the device.
const STORAGE_KEY = DEMO_MODE ? `sb-${new URL(url ?? 'http://localhost').hostname.split('.')[0]}-auth-token` : 'lawncare-login'

export const supabaseConfigured = Boolean(url && anonKey)

// A placeholder client keeps the app rendering a setup notice instead of crashing
// when .env.local has not been filled in yet.
export const supabase = createClient(
  url ?? 'http://localhost:54321',
  anonKey ?? 'missing-anon-key',
  { auth: { persistSession: true, autoRefreshToken: true, storageKey: STORAGE_KEY } },
)

/**
 * The login saved on this device, even when its hourly token has run out and there is no signal
 * to renew it. Good enough to open the saved route; the server still checks every request.
 */
export function storedSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Session | null
    return s?.user && s.refresh_token ? s : null
  } catch {
    return null
  }
}

export type Role = 'owner' | 'secretary' | 'receptionist' | 'crew' | 'client'

export interface Membership {
  company_id: string
  role: Role
  full_name: string
  client_id: string | null
  custom_role_id: string | null
  companies: { id: string; name: string; settings: CompanySettings; company_roles: CompanyRole[] } | null
}
