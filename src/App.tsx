import { useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { BrandMark } from './components/Brand'
import Layout from './components/Layout'
import Ready from './components/Ready'
import { AuthProvider, useAuth } from './lib/auth'
import { DEMO_MODE, savedDemoRole, signInAsDemo } from './lib/demo'
import { supabaseConfigured, type Role } from './lib/supabase'
import AcceptInvite from './pages/AcceptInvite'
import ClientDetail from './pages/ClientDetail'
import Clients from './pages/Clients'
import Home from './pages/Home'
import { PortalMessages, PortalRequest, PortalVisits } from './pages/Portal'
import Requests from './pages/Requests'
import Schedule from './pages/Schedule'
import Settings from './pages/Settings'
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

function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { active } = useAuth()
  return active && roles.includes(active.role) ? children : <Navigate to="/" replace />
}

const STAFF: Role[] = ['owner', 'secretary', 'receptionist']
const WORKERS: Role[] = [...STAFF, 'crew']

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
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <Routes>
          <Route path="/signin" element={DEMO_MODE ? <Navigate to="/" replace /> : <SignIn />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/invite/:token" element={<AcceptInvite />} />
          <Route element={<RequireCompany><Layout /></RequireCompany>}>
            <Route index element={<Home />} />
            <Route path="schedule" element={<RequireRole roles={STAFF}><Schedule /></RequireRole>} />
            <Route path="requests" element={<RequireRole roles={STAFF}><Requests /></RequireRole>} />
            <Route path="clients" element={<RequireRole roles={WORKERS}><Clients /></RequireRole>} />
            <Route path="clients/:id" element={<RequireRole roles={WORKERS}><ClientDetail /></RequireRole>} />
            <Route path="team" element={<RequireRole roles={WORKERS}><Team /></RequireRole>} />
            <Route path="settings" element={<RequireRole roles={['owner']}><Settings /></RequireRole>} />
            <Route path="visits" element={<RequireRole roles={['client']}><PortalVisits /></RequireRole>} />
            <Route path="messages" element={<RequireRole roles={['client']}><PortalMessages /></RequireRole>} />
            <Route path="request" element={<RequireRole roles={['client']}><PortalRequest /></RequireRole>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
