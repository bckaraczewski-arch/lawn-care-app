import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'

export default function Home() {
  const { active } = useAuth()
  const firstName = active?.full_name.split(' ')[0]

  return (
    <div className="page">
      <h1>{firstName ? `Hi, ${firstName}` : 'Welcome'}</h1>
      {active?.role === 'owner' ? (
        <div className="grid">
          <div className="card">
            <h2>Today's jobs</h2>
            <p className="muted">Scheduling arrives in the next step of the build.</p>
          </div>
          <div className="card">
            <h2>Your crew</h2>
            <p>
              <Link to="/team">Invite crew members</Link> so they can see their jobs on their phones.
            </p>
          </div>
        </div>
      ) : (
        <div className="card">
          <h2>Your route today</h2>
          <p className="muted">Your assigned jobs will show here, even without signal.</p>
        </div>
      )}
    </div>
  )
}
