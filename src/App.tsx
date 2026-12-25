import { useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { BrandMark } from './components/Brand'
import Layout from './components/Layout'
import Ready from './components/Ready'
import { AuthProvider, useAuth } from './lib/auth'
import { DEMO_MODE, savedDemoRole, signInAsDemo } from './lib/demo'
import { useCompany } from './lib/company'
import type { Permission } from './lib/permissions'
import { supabaseConfigured } from './lib/supabase'
import AcceptInvite from './pages/AcceptInvite'
import ClientDetail from './pages/ClientDetail'
import Billing from './pages/Billing'
import BillingDoc from './pages/BillingDoc'
import BillingEdit from './pages/BillingEdit'
import Clients from './pages/Clients'
import Home from './pages/Home'
import { PortalMessages, PortalRequest, PortalVisits } from './pages/Portal'
import Requests from './pages/Requests'
import Schedule from './pages/Schedule'
import Settings from './pages/settings/Settings'
import SignIn from './pages/SignIn'
import SignUp from './pages/SignUp'
import Team from './pages/Team'

function Loading({ label }: { label: string }) {
  return <div className="auth-page"><div className="loading" role="status"><BrandMark size={56} /><span className="sr-only">{label}</span></div></div>
}

// One automatic demo sign-in per page load, so a broken demo company shows an error instead of looping.
let demoAttempted = false

/**
 * Demo mode: signs in as the last demo role used instead of showing the login screen.
 * Also replaces a login saved on the device that has no company (an old test account, say).
 */
function DemoSignIn() {
  const [error, setError] = useState<string | null>(demoAttempted ? 'the demo company could not be opened' : null)
  useEffect(() => {
    if (demoAttempted) return
    demoAttempted = true
    void signInAsDemo(savedDemoRole()).then((e) => e && setError(e.message))
  }, [])
  if (!error) return <Loading label="Opening the demo…" />
  return (
    <div className="auth-page">
      <Ready />
      <div className="card">
        <h1>Demo unavailable</h1>
        <p>Couldn't open the demo company: {error}. Run <code>scripts/seed-demo.mjs</code> to create it.</p>
      </div>
    </div>
  )
}

function RequireCompany({ children }: { children: ReactNode }) {
  const { loading, session, active, loadError, refresh } = useAuth()
  const location = useLocation()
  if (loading) return <Loading label="Loading…" />
  if (!session && DEMO_MODE) return <DemoSignIn />
  if (!session) return <Navigate to="/signin" replace state={{ next: location.pathname }} />
  if (!active && DEMO_MODE && !demoAttempted) return <DemoSignIn />
  if (!active && loadError)
    return (
      <div className="auth-page">
        <Ready />
        <div className="card">
          <h1>Couldn't load your company</h1>
          <p>{loadError}</p>
          <button onClick={() => void refresh()}>Try again</button>
        </div>
      </div>
    )
  if (!active && DEMO_MODE) return <DemoSignIn />
  if (!active)
    return (
      <div className="auth-page">
        <Ready />
        <div className="card">
          <h1>No company yet</h1>
          <p>Your login isn't part of a company. Ask your employer for an invite link, or <Link to="/signup">create a company</Link>.</p>
        </div>
      </div>
    )
  return children
}

/** Opens the page only for people allowed to do at least one of these things. */
function Allow({ any, children }: { any: Permission[]; children: ReactNode }) {
  const { can } = useCompany()
  return any.some(can) ? children : <Navigate to="/" replace />
}

function Inbox() {
  const { readsRequests, readsMessages } = useCompany()
  return readsRequests || readsMessages ? <Requests /> : <Navigate to="/" replace />
}

function ClientOnly({ children }: { children: ReactNode }) {
  return useCompany().role === 'client' ? children : <Navigate to="/" replace />
}

function SetupNotice() {
  return (
    <div className="auth-page">
      <Ready />
      <div className="card">
        <h1>Almost there</h1>
        <p>Copy <code>.env.example</code> to <code>.env.local</code> and add your Supabase URL and anon key, then restart the dev server.</p>
      </div>
    </div>
  )
}

export default function App() {
  if (!supabaseConfigured) return <SetupNotice />
  return (
    <AuthProvider>
      {/* Keep the closing slash: without it the home address falls outside the offline copy. */}
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <Routes>
          <Route path="/signin" element={DEMO_MODE ? <Navigate to="/" replace /> : <SignIn />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/invite/:token" element={<AcceptInvite />} />
          <Route element={<RequireCompany><Layout /></RequireCompany>}>
            <Route index element={<Home />} />
            <Route path="schedule" element={<Allow any={['view_schedule']}><Schedule /></Allow>} />
            <Route path="requests" element={<Inbox />} />
            <Route path="clients" element={<Allow any={['view_clients']}><Clients /></Allow>} />
            <Route path="clients/:id" element={<Allow any={['view_clients']}><ClientDetail /></Allow>} />
            <Route path="billing" element={<Allow any={['view_billing', 'portal_billing']}><Billing /></Allow>} />
            <Route path="billing/new" element={<Allow any={['manage_billing']}><BillingEdit /></Allow>} />
            <Route path="billing/:id" element={<Allow any={['view_billing', 'portal_billing']}><BillingDoc /></Allow>} />
            <Route path="billing/:id/edit" element={<Allow any={['manage_billing']}><BillingEdit /></Allow>} />
            <Route path="team" element={<Allow any={['view_team']}><Team /></Allow>} />
            <Route path="settings/:section?" element={<Settings />} />
            <Route path="visits" element={<ClientOnly><PortalVisits /></ClientOnly>} />
            <Route path="messages" element={<Allow any={['portal_messages']}><PortalMessages /></Allow>} />
            <Route path="request" element={<Allow any={['portal_requests']}><PortalRequest /></Allow>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
