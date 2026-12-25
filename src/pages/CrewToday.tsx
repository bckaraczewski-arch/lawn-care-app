import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
import Icon from '../components/Icon'
import JobPhotos from '../components/JobPhotos'
import { useAuth } from '../lib/auth'
import { useCompany } from '../lib/company'
import { formatDay, today } from '../lib/dates'
import { loadSmsTemplates, render, smsHref, type Template } from '../lib/messages'
import { addPhotoOffline, compressImage, db, logSmsOffline, refreshCrewJobs, updateJobOffline, type CachedJob } from '../lib/offline'
import type { JobStatus } from '../lib/types'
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

  const currentId = sorted.find((j) => j.status === 'scheduled' || j.status === 'in_progress')?.id ?? null

  return (
    <div className="page crew">
      <section className="hero">
        <div className="row spread nowrap">
          <div>
            <h1>{tomorrow ? 'Tomorrow' : 'Today’s route'}</h1>
            <span className="label">{formatDay(day, { weekday: 'long', month: 'short', day: 'numeric' })}</span>
          </div>
          <button className="secondary" onClick={() => setDay(tomorrow ? today() : formatTomorrow())}>
            {tomorrow ? 'Back to today' : 'Tomorrow'} <Icon name={tomorrow ? 'chevronLeft' : 'chevronRight'} size={16} />
          </button>
        </div>
        {jobs === undefined ? <span className="label">Loading…</span> : sorted.length ? (
          <>
            <span className="figure">{remaining ? remaining : 'All done'} {remaining > 0 && <small>of {sorted.length} {sorted.length === 1 ? 'stop' : 'stops'} left</small>}</span>
            <div className="segments" aria-hidden>
              {sorted.map((j) => <i key={j.id} className={j.status === 'done' || j.status === 'skipped' ? j.status : !tomorrow && j.id === currentId ? 'now' : ''} />)}
            </div>
          </>
        ) : (
          <div className="label">No jobs assigned to you {tomorrow ? 'tomorrow' : 'today'}.</div>
        )}
      </section>
      {!online && <p className="notice">You’re offline. Keep working. Changes and photos will send when you have signal.</p>}
      {loadError && online && <p className="error small">Couldn’t refresh jobs: {loadError}. Showing the saved copy.</p>}
      {lastSync && <p className="muted small">Updated {lastSync.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>}

      {sorted.map((j, i) => (
        <Stop
          key={j.id}
          job={j}
          index={i}
          current={!tomorrow && j.id === currentId}
          open={open === j.id || (open === null && !tomorrow && j.id === currentId)}
          onToggle={() => setOpen(open === j.id || (open === null && j.id === currentId) ? '' : j.id)}
          readOnly={tomorrow}
          templates={templates}
          companyName={active!.companies?.name ?? ''}
        />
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
  current: boolean
  open: boolean
  onToggle: () => void
  readOnly: boolean
  templates: Template[]
  companyName: string
}

function Stop({ job, index, current, open, onToggle, readOnly, templates, companyName }: StopProps) {
  const p = job.properties
  const addr = [p?.address, p?.city].filter(Boolean).join(', ')
  const { can, feature, settings, statusLabel } = useCompany()
  const reasons = settings.skip_reasons ?? []
  const [choosing, setChoosing] = useState(false)
  const [notes, setNotes] = useState(job.crew_notes)
  const [busy, setBusy] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const pendingPhotos = useLiveQuery(() => db.photos.where('jobId').equals(job.id).toArray(), [job.id])
  const previews = useMemo(() => (pendingPhotos ?? []).map((ph) => ({ id: ph.id, url: URL.createObjectURL(ph.blob), kind: ph.kind })), [pendingPhotos])
  useEffect(() => () => previews.forEach((x) => URL.revokeObjectURL(x.url)), [previews])
  const unsent = useLiveQuery(() => db.outbox.where('jobId').equals(job.id).count(), [job.id])

  const answers = [...(p?.clients?.custom_values ?? []), ...(p?.custom_values ?? []), ...(job.custom_values ?? [])]
  const canText = can('text_clients')

  const phone = p?.clients?.phone
  function textFor(kind: 'on_the_way' | 'completed') {
    const t = templates.find((x) => x.kind === kind)
    if (!canText || !t || !phone || !p?.clients) return null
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

  function setStatus(status: JobStatus, reason?: string) {
    const patch: Parameters<typeof updateJobOffline>[1] = { status }
    if (status === 'in_progress') patch.started_at = new Date().toISOString()
    if (status === 'done') patch.completed_at = new Date().toISOString()
    if (status === 'scheduled') patch.completed_at = null
    const said = reason ? [notes, `Skipped: ${reason}`].filter(Boolean).join('\n') : notes
    if (said !== job.crew_notes) patch.crew_notes = said
    setNotes(said)
    setChoosing(false)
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
    <section className={`card stop status-${job.status} ${current ? 'current' : ''}`}>
      <button className="stop-head" onClick={onToggle} aria-expanded={open}>
        <span className="num">{job.status === 'done' ? <Icon name="check" size={18} strokeWidth={2.5} /> : index + 1}</span>
        <span>
          <strong>{p?.clients?.name}</strong>
          <span className="small muted">{job.services?.name}, {addr}</span>
          {job.teams && <span className="small muted">{job.teams.name}</span>}
        </span>
        {current ? <span className="badge now">Now</span> : job.status !== 'scheduled' && <span className={`badge status-${job.status}`}>{statusLabel(job.status)}</span>}
      </button>
      {open && (
        <div className="form">
          {(p?.gate_code || p?.notes || job.notes) && (
            <p className="info">
              {p?.gate_code && <>Gate code <b>{p.gate_code}</b></>}
              {p?.gate_code && (p?.notes || job.notes) && ' · '}
              {[p?.notes, job.notes].filter(Boolean).join(' · ')}
            </p>
          )}
          {answers.length > 0 && (
            <dl className="facts">
              {answers.map((a, i) => <div key={i}><dt>{a.custom_fields?.label}</dt><dd>{a.value}</dd></div>)}
            </dl>
          )}
          <div className="actions">
            <a className="action" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`} target="_blank" rel="noreferrer"><Icon name="navigate" size={22} />Directions</a>
            {phone && <a className="action" href={`tel:${phone}`}><Icon name="phone" size={22} />Call</a>}
            {!readOnly && otw && <a className="action" href={otw.href} onClick={otw.log}><Icon name="message" size={22} />On my way</a>}
            {!readOnly && can('add_photos') && (
              <label className="action">
                <Icon name="camera" size={22} />{busy ? 'Saving…' : 'Photo'}
                <input type="file" accept="image/*" capture="environment" multiple onChange={(e) => onPhoto(e, job.status === 'done' ? 'after' : job.status === 'scheduled' ? 'before' : 'after')} disabled={busy} aria-label="Add photo" />
              </label>
            )}
          </div>
          {!readOnly && (
            <>
              {photoError && <p className="error small">{photoError}</p>}
              {previews.length > 0 && (
                <div className="photos">
                  {previews.map((ph) => (
                    <span key={ph.id}><img src={ph.url} alt={`${ph.kind} photo, waiting to upload`} /><span className="tag">waiting</span></span>
                  ))}
                </div>
              )}
              {feature('photos') && <JobPhotos jobId={job.id} refreshKey={pendingPhotos?.length ?? 0} />}
              <label>Notes for the office
                <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== job.crew_notes && void updateJobOffline(job.id, { crew_notes: notes })} />
              </label>
              {(job.status === 'scheduled' || job.status === 'in_progress') && (
                <button className="big accent" onClick={() => setStatus('done')}><Icon name="check" size={20} strokeWidth={2.5} /> Mark done</button>
              )}
              <div className="row">
                {job.status === 'scheduled' && <button className="secondary" onClick={() => setStatus('in_progress')}><Icon name="play" size={16} /> Start</button>}
                {job.status === 'scheduled' && can('skip_jobs') && <button className="secondary" aria-expanded={reasons.length ? choosing : undefined} onClick={() => reasons.length ? setChoosing(!choosing) : setStatus('skipped')}><Icon name="skip" size={16} /> Skip</button>}
                {(job.status === 'done' || job.status === 'skipped') && <button className="secondary" onClick={() => setStatus('scheduled')}><Icon name="undo" size={16} /> Undo</button>}
                {doneText && job.status === 'done' && <a className="pill" href={doneText.href} onClick={doneText.log}><Icon name="message" size={16} /> Text: all done</a>}
              </div>
              {choosing && job.status === 'scheduled' && (
                <div className="row" role="group" aria-label="Why skip this stop?">
                  <span className="muted small">Why?</span>
                  {reasons.map((r) => <button key={r} className="secondary" onClick={() => setStatus('skipped', r)}>{r}</button>)}
                </div>
              )}
              {!!unsent && <p className="muted small"><Icon name="cloud" size={14} /> Saved on this phone. Will sync when online.</p>}
            </>
          )}
        </div>
      )}
    </section>
  )
}
