import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { myOutbox, myPhotos, removeUnsent, retryNow, type OutboxItem, type PendingPhoto } from '../lib/offline'
import { useOnline } from '../lib/useOnline'

/** Work saved on this phone that the server doesn't have yet, and anything it refused, with the reason. */
export default function UnsentCard({ userId }: { userId: string }) {
  const online = useOnline()
  const [busy, setBusy] = useState(false)
  const items = useLiveQuery(async () => [...(await myOutbox(userId)), ...(await myPhotos(userId))], [userId])
  if (!items?.length) return null
  const stuck = items.filter((x) => x.lastError)
  const waiting = items.length - stuck.length

  async function send() {
    setBusy(true)
    await retryNow()
    setBusy(false)
  }
  function remove(x: OutboxItem | PendingPhoto) {
    if (window.confirm(`Remove “${x.label ?? 'this update'}”? The office will not get it.`)) void removeUnsent(x)
  }

  const count = (n: number) => `${n} ${n === 1 ? 'update' : 'updates'}`
  if (!stuck.length) {
    // Offline, the notice above already says changes will send later.
    if (!online) return null
    return (
      <div className="notice row spread nowrap" role="status">
        <span>{count(waiting)} waiting to send.</span>
        <button className="link" onClick={send} disabled={busy}>{busy ? 'Sending…' : 'Send now'}</button>
      </div>
    )
  }
  return (
    <section className="card unsent" role="alert">
      <h2>{count(stuck.length)} not sent</h2>
      <p className="muted small">Saved on this phone. The office can’t see {stuck.length === 1 ? 'it' : 'them'} yet, so call them if it’s urgent.</p>
      <ul className="list">
        {stuck.map((x) => (
          <li key={x.id}>
            <span><strong>{x.label ?? 'Update'}</strong><br /><span className="error small">{x.lastError}</span></span>
            <button className="link danger" onClick={() => remove(x)}>Remove</button>
          </li>
        ))}
      </ul>
      <div className="row">
        <button className="secondary" onClick={send} disabled={busy || !online}>{busy ? 'Sending…' : 'Try again'}</button>
        {waiting > 0 && <span className="muted small">{count(waiting)} more waiting.</span>}
      </div>
    </section>
  )
}
