import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import Icon from '../components/Icon'
import JobPhotos from '../components/JobPhotos'
import UnsentCard from '../components/UnsentCard'
import { useAuth } from '../lib/auth'
import { useCompany } from '../lib/company'
import { addDays, formatDay, today } from '../lib/dates'
import { loadSmsTemplates, render, smsHref, type Template } from '../lib/messages'
import { addPhotoOffline, compressImage, db, logSmsOffline, refreshCrewJobs, updateJobOffline, type CachedJob } from '../lib/offline'
import { byRoute } from '../lib/route'
import type { JobStatus } from '../lib/types'
import { useOnline } from '../lib/useOnline'

const REFRESH_EVERY = 2 * 60_000

/** The crew member's route. Reads from the phone's offline copy, so it works with no signal. */
export default function CrewToday() {
  const { active, session } = useAuth()
  const online = useOnline()
  const userId = session!.user.id
  const companyId = active!.company_id
  const [tomorrow, setTomorrow] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [lastSync, setLastSync] = useState<Date | null>(null)
  const [templates, setTemplates] = useState<Template[]>([])

  useEffect(() => {
    void loadSmsTemplates(companyId).then(setTemplates)
  }, [companyId, online])

  useEffect(() => {
    if (!online) return
    let live = true
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      refreshCrewJobs(userId, companyId)
        .then(() => { if (live) { setLastSync(new Date()); setLoadError(null) } })
        .catch((e: Error) => live && setLoadError(e.message))
    }
    refresh()
    // Phones keep the app open for days, so pick up the office's changes when it is reopened and while it is on screen.
    const timer = window.setInterval(refresh, REFRESH_EVERY)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      live = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [online, userId, companyId])

  // Reopened the next morning, the route must move on to the new day, with or without signal.
  const [now, setNow] = useState(today)
  useEffect(() => {
    const check = () => setNow(today())
    const timer = window.setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  const day = tomorrow ? addDays(now, 1) : now

  const jobs = useLiveQuery(
    () => db.jobs.where('ownerUserId').equals(userId).filter((j) => j.scheduled_date === day && j.company_id === companyId).toArray(),
    [userId, companyId, day],
  )
  const sorted = useMemo(
    () => (jobs ?? []).slice().sort(byRoute),
    [jobs],
  )
  const remaining = sorted.filter((j) => j.status === 'scheduled' || j.status === 'in_progress').length

  const currentId = sorted.find((j) => j.status === 'scheduled' || j.status === 'in_progress')?.id ?? null

  return (
    <div className="page crew">
      <section className="hero">
        <div className="row spread nowrap">
          <div>
            <h1>{tomorrow ? 'Tomorrow' : 'Today’s route'}</h1>
            <span className="label">{formatDay(day, { weekday: 'long', month: 'short', day: 'numeric' })}</span>
          </div>
          <button className="secondary" onClick={() => setTomorrow(!tomorrow)}>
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
      <UnsentCard userId={userId} />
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
  const [saveError, setSaveError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const pendingPhotos = useLiveQuery(() => db.photos.where('jobId').equals(job.id).toArray(), [job.id])
  const previews = useMemo(() => (pendingPhotos ?? []).map((ph) => ({ id: ph.id, url: URL.createObjectURL(ph.blob), kind: ph.kind })), [pendingPhotos])
  useEffect(() => () => previews.forEach((x) => URL.revokeObjectURL(x.url)), [previews])
  const unsent = useLiveQuery(() => db.outbox.where('jobId').equals(job.id).count(), [job.id])

  const answers = [...(p?.clients?.custom_values ?? []), ...(p?.custom_values ?? []), ...(job.custom_values ?? [])]
  const canText = can('text_clients')

  // What a list of unsent changes calls this one, such as "Pat Green: Marked done, 2:14 PM".
  const label = (what: string) => `${p?.clients?.name ?? 'Stop'}: ${what}, ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  const save = (patch: Parameters<typeof updateJobOffline>[1], what: string, notesBase?: string) =>
    updateJobOffline(job.id, patch, label(what), notesBase)
      .then(() => setSaveError(null))
      .catch((e: Error) => setSaveError(`This phone couldn’t save that: ${e.message}. Try again, or call the office.`))

  // Notes save themselves shortly after typing stops, and when the stop closes, so an app that is
  // swiped away doesn't take them with it. `base` is the text the typing started from.
  const [draft, setDraft] = useState<string | null>(null)
  const typing = useRef<{ base: string; text: string } | null>(null)
  const notes = draft ?? job.crew_notes
  function type(text: string) {
    typing.current = { base: typing.current?.base ?? job.crew_notes, text }
    setDraft(text)
  }
  const saveNotes = () => {
    const t = typing.current
    if (!t || t.text === t.base) return
    typing.current = { base: t.text, text: t.text }
    void save({ crew_notes: t.text }, 'Notes', t.base)
  }
  const latestSave = useRef(saveNotes)
  useEffect(() => { latestSave.current = saveNotes })
  useEffect(() => {
    if (draft === null) return
    const timer = window.setTimeout(() => latestSave.current(), 800)
    return () => window.clearTimeout(timer)
  }, [draft])
  const saveNow = useCallback(() => latestSave.current(), [])
  useEffect(() => {
    document.addEventListener('visibilitychange', saveNow)
    return () => {
      document.removeEventListener('visibilitychange', saveNow)
      saveNow()
    }
  }, [saveNow])
  function doneTyping() {
    saveNotes()
    typing.current = null
    setDraft(null)
  }

  const phone = p?.clients?.phone
  const agreed = Boolean(p?.clients?.sms_opt_in)
  function textFor(kind: 'on_the_way' | 'completed') {
    const t = templates.find((x) => x.kind === kind)
    if (!canText || !agreed || !t || !phone || !p?.clients) return null
    const body = render(t.body, {
      client: p.clients.name, company: companyName, service: job.services?.name ?? '', date: job.scheduled_date, address: p.address,
    })
    return {
      href: smsHref(phone, body),
      log: () => void logSmsOffline({ userId: job.ownerUserId, label: label('Text sent'), jobId: job.id, companyId: job.company_id, clientId: p.clients!.id, kind, to: phone, body }),
    }
  }
  const otw = textFor('on_the_way')
  const doneText = textFor('completed')

  function setStatus(status: JobStatus, reason?: string) {
    const patch: Parameters<typeof updateJobOffline>[1] = { status }
    if (status === 'in_progress') patch.started_at = new Date().toISOString()
    if (status === 'done') patch.completed_at = new Date().toISOString()
    if (status === 'scheduled') patch.completed_at = null
    const base = typing.current?.base ?? job.crew_notes
    const said = reason ? [notes, `Skipped: ${reason}`].filter(Boolean).join('\n') : notes
    if (said !== base) patch.crew_notes = said
    typing.current = null
    setDraft(null)
    setChoosing(false)
    void save(patch, { done: 'Marked done', skipped: 'Skipped', in_progress: 'Started', scheduled: 'Undone', canceled: 'Canceled' }[status], patch.crew_notes === undefined ? undefined : base)
  }

  async function onPhoto(e: ChangeEvent<HTMLInputElement>, kind: 'before' | 'after') {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!files.length) return
    setBusy(true)
    setPhotoError(null)
    try {
      for (const f of files) {
        await addPhotoOffline({ userId: job.ownerUserId, label: label('Photo'), companyId: job.company_id, jobId: job.id, kind, blob: await compressImage(f) })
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
              {phone && canText && !agreed && <p className="muted small">This client hasn’t agreed to texts. Call instead.</p>}
              {saveError && <p className="error small" role="alert">{saveError}</p>}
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
                <textarea rows={2} value={notes} onChange={(e) => type(e.target.value)} onBlur={doneTyping} />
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
