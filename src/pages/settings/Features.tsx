import { useState } from 'react'
import { useCompany } from '../../lib/company'
import { FEATURES, type Feature } from '../../lib/settings'
import { Toggle } from './parts'

/** Each switch saves right away. */
export default function Features() {
  const { settings, feature, save } = useCompany()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function set(key: Feature, on: boolean) {
    setBusy(true)
    setError(await save({ features: { ...settings.features, [key]: on } }))
    setBusy(false)
  }

  return (
    <section className="card">
      {error && <p className="error" role="alert">{error}</p>}
      <div className="toggles">
        {FEATURES.map((f) => <Toggle key={f.key} name={f.name} help={f.help} on={feature(f.key)} disabled={busy} onChange={(on) => void set(f.key, on)} />)}
      </div>
      <p className="muted small" style={{ marginTop: '0.8rem' }}>Turning a feature off hides it for everyone. Nothing is deleted, so you can turn it back on later.</p>
    </section>
  )
}
