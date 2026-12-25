// Development shortcut: with VITE_DEMO_MODE=true the app skips the login screen and signs
// straight into the "Demo Lawn Co" company (created by scripts/seed-demo.mjs), with a switcher
// to view the app as each role. The demo accounts belong only to that company, so row-level
// security keeps every real company's data out of reach. The real app, with login, is a second build
// of the same code with VITE_DEMO_MODE=false (see .github/workflows/deploy-pages.yml).
import demo from './demo-accounts.json'
import { db, flush } from './offline'
import { DEMO_MODE, supabase, type Role } from './supabase'

export { DEMO_MODE }
export const DEMO_ACCOUNTS = demo.accounts as { role: Role; name: string; email: string }[]

const ROLE_KEY = 'demoRole'

export function savedDemoRole(): Role {
  const r = localStorage.getItem(ROLE_KEY) as Role | null
  return DEMO_ACCOUNTS.some((a) => a.role === r) ? (r as Role) : 'owner'
}

export async function signInAsDemo(role: Role) {
  const account = DEMO_ACCOUNTS.find((a) => a.role === role) ?? DEMO_ACCOUNTS[0]
  localStorage.setItem(ROLE_KEY, account.role)
  // Anything still unsent stays on the device under the last role and sends when it is picked again.
  await flush()
  await db.jobs.clear()
  const { data } = await supabase.auth.getSession()
  if (data.session) await supabase.auth.signOut({ scope: 'local' })
  const { error } = await supabase.auth.signInWithPassword({ email: account.email, password: demo.password })
  return error
}
