// Development shortcut: with VITE_DEMO_MODE=true the app skips the login screen and signs
// straight into the "Demo Lawn Co" company (created by scripts/seed-demo.mjs), with a switcher
// to view the app as each role. The demo accounts belong only to that company, so row-level
// security keeps every real company's data out of reach. Set VITE_DEMO_MODE=false to bring login back.
import demo from './demo-accounts.json'
import { db, flush } from './offline'
import { supabase, type Role } from './supabase'

export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true'
export const DEMO_ACCOUNTS = demo.accounts as { role: Role; name: string; email: string }[]

const ROLE_KEY = 'demoRole'

export function savedDemoRole(): Role {
  const r = localStorage.getItem(ROLE_KEY) as Role | null
  return DEMO_ACCOUNTS.some((a) => a.role === r) ? (r as Role) : 'owner'
}

export async function signInAsDemo(role: Role) {
  const account = DEMO_ACCOUNTS.find((a) => a.role === role) ?? DEMO_ACCOUNTS[0]
  localStorage.setItem(ROLE_KEY, account.role)
  // Send anything the last role saved offline, then start the next role with a clean device cache.
  await flush()
  await Promise.all([db.jobs.clear(), db.outbox.clear(), db.photos.clear()])
  const { data } = await supabase.auth.getSession()
  if (data.session) await supabase.auth.signOut({ scope: 'local' })
  const { error } = await supabase.auth.signInWithPassword({ email: account.email, password: demo.password })
  return error
}
