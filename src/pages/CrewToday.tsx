import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
import JobPhotos from '../components/JobPhotos'
import { useAuth } from '../lib/auth'
import { formatDay, today } from '../lib/dates'
import { loadSmsTemplates, render, smsHref, type Template } from '../lib/messages'
import { addPhotoOffline, compressImage, db, logSmsOffline, refreshCrewJobs, updateJobOffline, type CachedJob } from '../lib/offline'
import { STATUS_LABEL, type JobStatus } from '../lib/types'
import { useOnline } from '../lib/useOnline'

/** The crew member's route. Reads from the phone's offline copy, so it works with no signal. */
export default function CrewToday() {
  const { active, session } = useAuth()
  const online = useOnline()
  const userId = session!.user.id
  const companyId = active!.company_id
  const [day, setDay] = useState(today())
  const [open, setOpen] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [lastSync, setLastSync] = useState<Date | null>(null)
  const [templates, setTemplates] = useState<Template[]>([])

  useEffect(() => {
    void loadSmsTemplates(companyId).then(setTemplates)
  }, [companyId, online])

  useEffect(() => {
    if (!online) return
    refreshCrewJobs(userId, companyId)
      .then(() => { setLastSync(new Date()); setLoadError(null) })
      .catch((e: Error) => setLoadError(e.message))
  }, [online, userId, companyId])

  const jobs = useLiveQuery(
    () => db.jobs.where('ownerUserId').equals(userId).filter((j) => j.scheduled_date === day && j.company_id === companyId).toArray(),
    [userId, companyId, day],
  )
  const sorted = useMemo(
    () => (jobs ?? []).slice().sort((a, b) => a.route_order - b.route_order || a.id.localeCompare(b.id)),
    [jobs],
  )
  const remaining = sorted.filter((j) => j.status === 'scheduled' || j.status === 'in_progress').length
  const tomorrow = day !== today()

  return (
    <div className="page">
      <div className="row spread">
        <h1>{tomorrow ? 'Tomorrow' : "Today's route"}</h1>
        <button className="secondary" onClick={() => setDay(tomorrow ? today() : formatTomorrow())}>
          {tomorrow ? 'Back to today' : 'Tomorrow'}
        </button>
      </div>
      <p className="muted">
        {jobs === undefined ? 'Loading…' : sorted.length ? `${remaining} of ${sorted.length} left · ${formatDay(day)}` : `No jobs assigned to you ${tomorrow ? 'tomorrow' : 'today'}.`}
      </p>
      {!online && <p className="notice">You're offline. Keep working; changes and photos will send when you have signal.</p>}
      {loadError && online && <p className="error small">Couldn't refresh jobs: {loadError}. Showing the saved copy.</p>}
      {lastSync && <p className="muted small">Updated {lastSync.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>}

      {sorted.map((j, i) => (
        <Stop key={j.id} job={j} index={i} open={open === j.id} onToggle={() => setOpen(open === j.id ? null : j.id)} readOnly={tomorrow} templates={templates} companyName={active!.companies?.name ?? ''} />
      ))}
    </div>
  )
}

function formatTomorrow() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

interface StopProps {
  job: CachedJob
  index: number
  open: boolean
  onToggle: () => void
  readOnly: boolean
  templates: Template[]
  companyName: string
}

function Stop({ job, index, open, onToggle, readOnly, templates, companyName }: StopProps) {
  const p = job.properties
  const addr = [p?.address, p?.city].filter(Boolean).join(', ')
  const [notes, setNotes] = useState(job.crew_notes)
  const [busy, setBusy] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const pendingPhotos = useLiveQuery(() => db.photos.where('jobId').equals(job.id).toArray(), [job.id])
  const previews = useMemo(() => (pendingPhotos ?? []).map((ph) => ({ id: ph.id, url: URL.createObjectURL(ph.blob), kind: ph.kind })), [pendingPhotos])
  useEffect(() => () => previews.forEach((x) => URL.revokeObjectURL(x.url)), [previews])
  const unsent = useLiveQuery(() => db.outbox.where('jobId').equals(job.id).count(), [job.id])

  const phone = p?.clients?.phone
  function textFor(kind: 'on_the_way' | 'completed') {
    const t = templates.find((x) => x.kind === kind)
    if (!t || !phone || !p?.clients) return null
    const body = render(t.body, {
      client: p.clients.name, company: companyName, service: job.services?.name ?? '', date: job.scheduled_date, address: p.address,
    })
    return {
      href: smsHref(phone, body),
      log: () => void logSmsOffline({ jobId: job.id, companyId: job.company_id, clientId: p.clients!.id, kind, to: phone, body }),
    }
  }
  const otw = textFor('on_the_way')
  const doneText = textFor('completed')

  function setStatus(status: JobStatus) {
    const patch: Parameters<typeof updateJobOffline>[1] = { status }
    if (status === 'in_progress') patch.started_at = new Date().toISOString()
    if (status === 'done') patch.completed_at = new Date().toISOString()
    if (status === 'scheduled') patch.completed_at = null
    if (notes !== job.crew_notes) patch.crew_notes = notes
    void updateJobOffline(job.id, patch)
  }

  async function onPhoto(e: ChangeEvent<HTMLInputElement>, kind: 'before' | 'after') {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!files.length) return
    setBusy(true)
    setPhotoError(null)
    try {
      for (const f of files) {
        await addPhotoOffline({ companyId: job.company_id, jobId: job.id, kind, blob: await compressImage(f) })
      }
    } catch (err) {
      setPhotoError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={`card stop status-${job.status}`}>
      <button className="stop-head" onClick={onToggle}>
        <span className="num">{index + 1}</span>
        <span>
          <strong>{p?.clients?.name}</strong>
          <span className="small">{job.services?.name} · {addr}</span>
        </span>
        <span className={`badge status-${job.status}`}>{STATUS_LABEL[job.status]}</span>
      </button>
      {open && (
        <div className="form">
          {p?.gate_code && <p><strong>Gate code:</strong> {p.gate_code}</p>}
          {(p?.notes || job.notes) && <p className="small">{[p?.notes, job.notes].filter(Boolean).join(' · ')}</p>}
          <div className="row">
            <a className="pill" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`} target="_blank" rel="noreferrer">Directions</a>
            {phone && <a className="pill" href={`tel:${phone}`}>Call client</a>}
            {!readOnly && otw && <a className="pill" href={otw.href} onClick={otw.log}>Text: on my way</a>}
            {!readOnly && doneText && job.status === 'done' && <a className="pill" href={doneText.href} onClick={doneText.log}>Text: all done</a>}
          </div>
          {!readOnly && (
            <>
              <label>Notes for the office
                <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== job.crew_notes && void updateJobOffline(job.id, { crew_notes: notes })} />
              </label>
              <div className="row">
                <label className="pill file">
                  Before photo
                  <input type="file" accept="image/*" capture="environment" multiple onChange={(e) => onPhoto(e, 'before')} disabled={busy} />
                </label>
                <label className="pill file">
                  After photo
                  <input type="file" accept="image/*" capture="environment" multiple onChange={(e) => onPhoto(e, 'after')} disabled={busy} />
                </label>
                {busy && <span className="muted small">Saving photo…</span>}
              </div>
              {photoError && <p className="error small">{photoError}</p>}
              {previews.length > 0 && (
                <div className="photos">
                  {previews.map((ph) => (
                    <span key={ph.id}><img src={ph.url} alt={`${ph.kind} photo, waiting to upload`} /><span className="tag">waiting</span></span>
                  ))}
                </div>
              )}
              <JobPhotos jobId={job.id} refreshKey={pendingPhotos?.length ?? 0} />
              <div className="row">
                {job.status === 'scheduled' && <button onClick={() => setStatus('in_progress')}>Start</button>}
                {(job.status === 'scheduled' || job.status === 'in_progress') && <button onClick={() => setStatus('done')}>Mark done</button>}
                {job.status === 'scheduled' && <button className="secondary" onClick={() => setStatus('skipped')}>Skip</button>}
                {(job.status === 'done' || job.status === 'skipped') && <button className="secondary" onClick={() => setStatus('scheduled')}>Undo</button>}
              </div>
              {!!unsent && <p className="muted small">Saved on this phone. Will sync when online.</p>}
            </>
          )}
        </div>
      )}
    </section>
  )
}
