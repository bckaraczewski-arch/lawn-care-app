import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { countUnsent, db, flush } from './offline'
import { storedSession, supabase, type Membership } from './supabase'
import { applyTheme } from './theme'

const ACTIVE_KEY = 'activeCompanyId'
const PENDING_COMPANY_KEY = 'pendingCompany'

// The person's companies, kept on the device so the app opens at once and without signal.
const SAVED_KEY = 'savedMemberships'
function savedMemberships(userId: string | undefined): Membership[] | null {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null') as { userId: string; memberships: Membership[] } | null
    return saved && saved.userId === userId && saved.memberships.length ? saved.memberships : null
  } catch {
    return null
  }
}
function saveMemberships(userId: string, memberships: Membership[]) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify({ userId, memberships }))
  } catch { /* Storage full: the app still works, it just needs signal to open. */ }
}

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
  // Start from what the device remembers, then check with the server in the background.
  const [start] = useState(() => {
    const s = storedSession()
    const saved = savedMemberships(s?.user.id)
    return saved ? { session: s, memberships: saved } : null
  })
  const [loading, setLoading] = useState(!start)
  const [session, setSession] = useState<Session | null>(start?.session ?? null)
  const [memberships, setMemberships] = useState<Membership[]>(start?.memberships ?? [])
  // Whose memberships are loaded. Until it matches the session, "no company" just means "not known yet".
  const [loadedFor, setLoadedFor] = useState<string | null>(start?.session?.user.id ?? null)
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
    // A failed check says nothing about the person's companies, so keep the last known answer.
    const found = error ? savedMemberships(s.user.id) ?? [] : (data as unknown as Membership[])
    if (!error) saveMemberships(s.user.id, found)
    setMemberships(found)
    setLoadedFor(s.user.id)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      // With no signal an expired login can't be renewed and comes back empty, though it is still saved.
      const s = data.session ?? storedSession()
      setSession(s)
      await loadMemberships(s)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, fresh) => {
      const s = fresh ?? (event === 'SIGNED_OUT' ? null : storedSession())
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
      const unsent = session ? await countUnsent(session.user.id) : 0
      if (unsent && !window.confirm(`${unsent} ${unsent === 1 ? 'update hasn’t' : 'updates haven’t'} been sent yet. They stay on this phone and send when you sign in here again. Sign out now?`)) return
      await db.jobs.clear()
      await supabase.auth.signOut()
      localStorage.removeItem(SAVED_KEY)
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
