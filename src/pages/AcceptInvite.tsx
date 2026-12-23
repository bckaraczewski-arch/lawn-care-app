import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import Brand from '../components/Brand'
import Ready from '../components/Ready'
import { ROLE_LABEL } from '../lib/roles'
import { supabase, type Role } from '../lib/supabase'

/** A crew member opens the invite link the owner texted them. */
export default function AcceptInvite() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const { session, refresh, setActiveCompany } = useAuth()
  const [invite, setInvite] = useState<{ company_name: string; role: Role; client_name: string | null } | null | undefined>(undefined)
  const [mode, setMode] = useState<'signup' | 'signin'>('signup')
  const [form, setForm] = useState({ fullName: '', email: '', password: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase.rpc('peek_invite', { invite_token: token }).then(({ data }) => {
      setInvite((data as { company_name: string; role: Role; client_name: string | null }[] | null)?.[0] ?? null)
    })
  }, [token])

  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value })

  async function accept(name: string) {
    const { data, error } = await supabase.rpc('accept_invite', { invite_token: token, member_name: name })
    if (error) throw error
    await refresh()
    setActiveCompany(data as string)
    navigate('/', { replace: true })
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (!session) {
        const res =
          mode === 'signup'
            ? await supabase.auth.signUp({
                email: form.email,
                password: form.password,
                options: { data: { full_name: form.fullName } },
              })
            : await supabase.auth.signInWithPassword({ email: form.email, password: form.password })
        if (res.error) throw res.error
        if (!res.data.session) {
          setError('Confirm your email from the link we sent, then open this invite link again.')
          return
        }
      }
      await accept(form.fullName || (session?.user.user_metadata.full_name as string) || '')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (invite === undefined) return <div className="auth-page"><p>Loading invite…</p></div>
  if (invite === null)
    return (
      <div className="auth-page">
        <Ready />
        <div className="card">
          <h1>Invite not valid</h1>
          <p>This invite link has expired or was already used. Ask the business owner for a new one.</p>
        </div>
      </div>
    )

  return (
    <div className="auth-page">
      <Ready />
      <form className="card" onSubmit={onSubmit}>
        <Brand />
        <h1>Join {invite.company_name}</h1>
        <p className="muted">
          {invite.role === 'client'
            ? `See your upcoming visits, photos of finished work, and message ${invite.company_name} directly.`
            : `You've been invited as ${/^[aeiou]/i.test(ROLE_LABEL[invite.role]) ? 'an' : 'a'} ${ROLE_LABEL[invite.role].toLowerCase()}.`}
        </p>
        {!session && (
          <div className="tabs">
            <button type="button" className={mode === 'signup' ? 'active' : ''} onClick={() => setMode('signup')}>New account</button>
            <button type="button" className={mode === 'signin' ? 'active' : ''} onClick={() => setMode('signin')}>I have an account</button>
          </div>
        )}
        {(session || mode === 'signup') && (
          <label>
            Your name
            <input required autoComplete="name" value={form.fullName} onChange={set('fullName')} />
          </label>
        )}
        {!session && (
          <>
            <label>
              Email
              <input type="email" required autoComplete="email" value={form.email} onChange={set('email')} />
            </label>
            <label>
              Password
              <input type="password" required minLength={8} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={form.password} onChange={set('password')} />
            </label>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <button className="big accent" disabled={busy}>{busy ? 'Joining…' : `Join ${invite.company_name}`}</button>
      </form>
    </div>
  )
}
