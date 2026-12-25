import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { db, flush } from './offline'
import { supabase, type Membership } from './supabase'
import { applyTheme } from './theme'

const ACTIVE_KEY = 'activeCompanyId'
const PENDING_COMPANY_KEY = 'pendingCompany'

interface AuthState {
  loading: boolean
  session: Session | null
  memberships: Membership[]
  active: Membership | null
  /** Set when the company lookup failed (for example a network error or an expired login). */
  loadError: string | null
  setActiveCompany: (id: string) => void
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

/** Saved during signup when email confirmation means there is no session yet. */
export function savePendingCompany(companyName: string, ownerName: string) {
  localStorage.setItem(PENDING_COMPANY_KEY, JSON.stringify({ companyName, ownerName }))
}

async function createPendingCompany() {
  const raw = localStorage.getItem(PENDING_COMPANY_KEY)
  if (!raw) return
  const { companyName, ownerName } = JSON.parse(raw) as { companyName: string; ownerName: string }
  const { error } = await supabase.rpc('create_company', { company_name: companyName, owner_name: ownerName })
  if (!error) localStorage.removeItem(PENDING_COMPANY_KEY)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [session, setSession] = useState<Session | null>(null)
  const [memberships, setMemberships] = useState<Membership[]>([])
  // Whose memberships are loaded. Until it matches the session, "no company" just means "not known yet".
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY))

  // Several loads can overlap (sign-in event, then a refresh after creating a company).
  // Only the most recent one is allowed to set state.
  const loadSeq = useRef(0)
  const loadMemberships = useCallback(async (s: Session | null) => {
    const seq = ++loadSeq.current
    if (!s) {
      setMemberships([])
      return
    }
    await createPendingCompany()
    const { data, error } = await supabase
      .from('memberships')
      .select('company_id, role, full_name, client_id, custom_role_id, companies(id, name, settings, company_roles(id, name, base, builtin, permissions))')
      .eq('user_id', s.user.id)
      .order('created_at')
    if (seq !== loadSeq.current) return
    setLoadError(error ? error.message : null)
    setMemberships((data as unknown as Membership[]) ?? [])
    setLoadedFor(s.user.id)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      await loadMemberships(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') void loadMemberships(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [loadMemberships])

  const active = memberships.find((m) => m.company_id === activeId) ?? memberships[0] ?? null

  // The company's own colors and name apply as soon as they are known.
  const settings = active?.companies?.settings
  const appName = settings?.app_name
  const accent = settings?.accent
  const known = Boolean(settings)
  useEffect(() => {
    if (known) applyTheme(accent, appName)
  }, [known, accent, appName])

  const value: AuthState = {
    loading: loading || (session !== null && loadedFor !== session.user.id),
    session,
    memberships,
    active,
    loadError,
    setActiveCompany: (id) => {
      localStorage.setItem(ACTIVE_KEY, id)
      setActiveId(id)
    },
    // Reads the session fresh: right after sign-up, the `session` in this render is still null.
    refresh: async () => loadMemberships((await supabase.auth.getSession()).data.session),
    signOut: async () => {
      await flush()
      const unsent = (await db.outbox.count()) + (await db.photos.count())
      if (unsent && !window.confirm(`${unsent} changes haven't synced yet and will be lost if you sign out. Sign out anyway?`)) return
      await Promise.all([db.jobs.clear(), db.outbox.clear(), db.photos.clear()])
      await supabase.auth.signOut()
      localStorage.removeItem(ACTIVE_KEY)
    },
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
