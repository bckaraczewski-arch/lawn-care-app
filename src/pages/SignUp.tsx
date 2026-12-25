import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { savePendingCompany, useAuth } from '../lib/auth'
import Brand from '../components/Brand'
import Ready from '../components/Ready'
import { supabase } from '../lib/supabase'

/** Owner signup: creates the login, then the company with the owner as its first member. */
export default function SignUp() {
  const navigate = useNavigate()
  const { refresh } = useAuth()
  const [form, setForm] = useState({ fullName: '', companyName: '', email: '', password: '' })
  const [error, setError] = useState<string | null>(null)
  const [checkEmail, setCheckEmail] = useState(false)
  const [busy, setBusy] = useState(false)

  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value })

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.auth.signUp({
      email: form.email,
      password: form.password,
      options: { data: { full_name: form.fullName }, emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL}` },
    })
    if (error) {
      setBusy(false)
      setError(error.message)
      return
    }
    if (!data.session) {
      // Email confirmation is on: create the company the first time they sign in.
      savePendingCompany(form.companyName, form.fullName)
      setBusy(false)
      setCheckEmail(true)
      return
    }
    const { error: rpcError } = await supabase.rpc('create_company', {
      company_name: form.companyName,
      owner_name: form.fullName,
    })
    setBusy(false)
    if (rpcError) {
      setError(rpcError.message)
      return
    }
    await refresh()
    navigate('/', { replace: true })
  }

  if (checkEmail) {
    return (
      <div className="auth-page">
        <div className="card">
          <h1>Check your email</h1>
          <p>We sent a confirmation link to {form.email}. Open it, then sign in to finish setting up {form.companyName}.</p>
          <Link to="/signin">Go to sign in</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="auth-page">
      <Ready />
      <form className="card" onSubmit={onSubmit}>
        <Brand />
        <h1>Create your company account</h1>
        <label>
          Your name
          <input required autoComplete="name" value={form.fullName} onChange={set('fullName')} />
        </label>
        <label>
          Company name
          <input required autoComplete="organization" value={form.companyName} onChange={set('companyName')} />
        </label>
        <label>
          Email
          <input type="email" required autoComplete="email" value={form.email} onChange={set('email')} />
        </label>
        <label>
          Password
          <input type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={set('password')} />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="big accent" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
        <p className="muted">
          Already have an account? <Link to="/signin">Sign in</Link>
        </p>
      </form>
    </div>
  )
}
