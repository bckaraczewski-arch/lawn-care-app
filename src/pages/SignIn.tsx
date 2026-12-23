import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import Brand from '../components/Brand'
import Ready from '../components/Ready'
import { supabase } from '../lib/supabase'

export default function SignIn() {
  const navigate = useNavigate()
  const location = useLocation()
  const next = (location.state as { next?: string } | null)?.next ?? '/'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    setBusy(false)
    if (error) setError(error.message)
    else navigate(next, { replace: true })
  }

  return (
    <div className="auth-page">
      <Ready />
      <form className="card" onSubmit={onSubmit}>
        <Brand />
        <h1>Sign in</h1>
        <label>
          Email
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="big accent" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted">
          New business? <Link to="/signup">Create a company account</Link>
        </p>
      </form>
    </div>
  )
}
