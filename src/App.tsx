import type { ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import { AuthProvider, useAuth } from './lib/auth'
import { supabaseConfigured } from './lib/supabase'
import AcceptInvite from './pages/AcceptInvite'
import Home from './pages/Home'
import SignIn from './pages/SignIn'
import SignUp from './pages/SignUp'
import Team from './pages/Team'

function RequireCompany({ children }: { children: ReactNode }) {
  const { loading, session, active } = useAuth()
  const location = useLocation()
  if (loading) return <div className="auth-page"><p>Loading…</p></div>
  if (!session) return <Navigate to="/signin" replace state={{ next: location.pathname }} />
  if (!active)
    return (
      <div className="auth-page">
        <div className="card">
          <h1>No company yet</h1>
          <p>Your login isn't part of a company. Ask your employer for an invite link, or <Link to="/signup">create a company</Link>.</p>
        </div>
      </div>
    )
  return children
}

function SetupNotice() {
  return (
    <div className="auth-page">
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
      <BrowserRouter>
        <Routes>
          <Route path="/signin" element={<SignIn />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/invite/:token" element={<AcceptInvite />} />
          <Route element={<RequireCompany><Layout /></RequireCompany>}>
            <Route index element={<Home />} />
            <Route path="team" element={<Team />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
