import Dexie, { type EntityTable } from 'dexie'
import { addDays, today } from './dates'
import { DEMO_MODE, supabase } from './supabase'
import { CREW_JOB_SELECT, type CrewJobRow, type JobRow } from './types'

/**
 * Crew offline store.
 * - `jobs`: the crew member's jobs for today and tomorrow, cached on the phone.
 * - `outbox`: changes made on the phone, sent to the server in order when online.
 * - `photos`: pictures waiting to upload.
 *
 * Nothing in `outbox` or `photos` is ever deleted until the server has it or the person removes it.
 * When the server refuses something, it stays, is tried again now and then, and the route says so.
 */
interface Unsent {
  /** Who made the change. Only their login sends it. Missing on items saved before this existed. */
  userId?: string
  /** What the crew member sees if this can't be sent. */
  label?: string
  attempts: number
  lastError?: string
  /** Not tried again before this time, unless the person asks. */
  nextTry?: number
}

export interface OutboxItem extends Unsent {
  id?: number
  jobId: string
  patch: Partial<Pick<JobRow, 'status' | 'crew_notes' | 'started_at' | 'completed_at'>>
  /** The notes this change started from, so a teammate's notes written meanwhile are kept. */
  notesBase?: string
  /** When set, this item logs a text sent from the phone instead of changing the job. */
  message?: { id: string; company_id: string; client_id: string; kind: string; to_address: string; body: string; created_at: string }
  createdAt: number
}

export interface PendingPhoto extends Unsent {
  id: string
  companyId: string
  jobId: string
  kind: 'before' | 'after' | 'issue'
  blob: Blob
  takenAt: string
}

export interface CachedJob extends CrewJobRow {
  ownerUserId: string
}

class OfflineDB extends Dexie {
  jobs!: EntityTable<CachedJob, 'id'>
  outbox!: EntityTable<OutboxItem, 'id'>
  photos!: EntityTable<PendingPhoto, 'id'>
  constructor() {
    // The demo and the real app share an address, so each has its own store.
    super(DEMO_MODE ? 'lawncare-offline' : 'lawncare-crew')
    this.version(1).stores({
      jobs: 'id, ownerUserId, scheduled_date',
      outbox: '++id, jobId, createdAt',
      photos: 'id, jobId',
    })
  }
}

export const db = new OfflineDB()

const belongsTo = (userId: string) => (x: Unsent) => !x.userId || x.userId === userId
export const myOutbox = (userId: string) => db.outbox.orderBy('id').filter(belongsTo(userId)).toArray()
export const myPhotos = (userId: string) => db.photos.filter(belongsTo(userId)).toArray()
export const countUnsent = async (userId: string) =>
  (await db.outbox.filter(belongsTo(userId)).count()) + (await db.photos.filter(belongsTo(userId)).count())

/** How many of them the server refused, so the person may need to call the office. */
export const countRefused = async (userId: string) =>
  [...(await myOutbox(userId)), ...(await myPhotos(userId))].filter((x) => x.lastError).length

/** Combine notes written on this phone with notes someone else saved since `base`. */
export function mergeNotes(base: string, mine: string, theirs: string): string {
  if (theirs === base || theirs === mine) return mine
  if (mine && theirs.includes(mine)) return theirs
  if (base && theirs.includes(base)) return theirs.replace(base, () => mine).trim()
  if (mine.includes(theirs)) return mine
  return [theirs, mine].filter(Boolean).join('\n')
}

/** A job as it will look once this phone's unsent changes have arrived. */
function withUnsent<T extends CrewJobRow>(job: T, pending: OutboxItem[]): T {
  return pending.filter((p) => p.jobId === job.id).reduce((acc, p) => ({
    ...acc, ...p.patch,
    ...(p.patch.crew_notes !== undefined && { crew_notes: mergeNotes(p.notesBase ?? acc.crew_notes, p.patch.crew_notes, acc.crew_notes) }),
  }), job)
}

/** Goes up each time a change reaches the server. */
let delivered = 0

/** Pull the crew member's jobs (their own and their teams') for today and tomorrow into the phone. Local unsent edits win. */
export async function refreshCrewJobs(userId: string, companyId: string): Promise<void> {
  const before = delivered
  const teams = await supabase.from('team_members').select('team_id').eq('company_id', companyId).eq('user_id', userId)
  if (teams.error) throw teams.error
  const teamIds = teams.data.map((t) => t.team_id as string)
  const { data, error } = await supabase
    .from('jobs')
    .select(CREW_JOB_SELECT)
    .eq('company_id', companyId)
    .or([`crew_user_id.eq.${userId}`, ...(teamIds.length ? [`team_id.in.(${teamIds.join(',')})`] : [])].join(','))
    .gte('scheduled_date', today())
    .lte('scheduled_date', addDays(today(), 1))
    .neq('status', 'canceled')
  if (error) throw error
  const rows = (data as unknown as CrewJobRow[]) ?? []
  const saved = await db.transaction('rw', db.jobs, db.outbox, async () => {
    // A change that arrived while this list was loading may be missing from it. Load it again.
    if (delivered !== before) return false
    const pending = await myOutbox(userId)
    const merged = rows.map((r) => ({ ...withUnsent(r, pending), ownerUserId: userId }))
    const keep = new Set(rows.map((r) => r.id))
    const stale = (await db.jobs.where('ownerUserId').equals(userId).toArray()).filter(
      (j) => !keep.has(j.id) && !pending.some((p) => p.jobId === j.id),
    )
    await db.jobs.bulkDelete(stale.map((j) => j.id))
    await db.jobs.bulkPut(merged)
    return true
  })
  if (!saved) return refreshCrewJobs(userId, companyId)
}

/**
 * Change a job on the phone right away and queue the change for the server.
 * Rejects if the phone could not save it, so the screen can say so.
 */
export async function updateJobOffline(jobId: string, patch: OutboxItem['patch'], label: string, notesBase?: string) {
  await db.transaction('rw', db.jobs, db.outbox, async () => {
    const job = await db.jobs.get(jobId)
    const item: OutboxItem = { jobId, userId: job?.ownerUserId, patch, label, notesBase, createdAt: Date.now(), attempts: 0 }
    if (job) await db.jobs.put(withUnsent(job, [item]))
    await db.outbox.add(item)
  })
  void flush()
}

/** Record that a text was sent from this phone (synced to the client's message history). */
export async function logSmsOffline(m: { userId: string; jobId: string; companyId: string; clientId: string; kind: string; to: string; body: string; label: string }) {
  await db.outbox.add({
    jobId: m.jobId,
    userId: m.userId,
    label: m.label,
    patch: {},
    message: {
      id: crypto.randomUUID(), company_id: m.companyId, client_id: m.clientId, kind: m.kind,
      to_address: m.to, body: m.body, created_at: new Date().toISOString(),
    },
    createdAt: Date.now(),
    attempts: 0,
  })
  void flush()
}

export async function addPhotoOffline(p: Omit<PendingPhoto, 'id' | 'attempts' | 'takenAt'>) {
  await db.photos.add({ ...p, id: crypto.randomUUID(), takenAt: new Date().toISOString(), attempts: 0 })
  void flush()
}

/** Forget one change the server won't take. Only ever called when the person asks. */
export async function removeUnsent(x: OutboxItem | PendingPhoto) {
  await ('blob' in x ? db.photos.delete(x.id) : db.outbox.delete(x.id!))
}

/** `null` = the server has it. `later` = no connection or login right now, so stop and wait. */
type Outcome = null | 'later' | { refused: string }

const SEND_TIMEOUT = 20_000
const PHOTO_TIMEOUT = 90_000

/** Status 0 is a request that never got an answer; 401 is a login being renewed. */
function outcome(status: number | undefined, error: { message: string } | null): Outcome {
  if (!error) return null
  if (!navigator.onLine || !status || status === 401 || status === 408 || status === 429) return 'later'
  return { refused: status >= 500 ? 'The server had a problem.' : error.message }
}

async function sendItem(item: OutboxItem): Promise<Outcome> {
  const signal = AbortSignal.timeout(SEND_TIMEOUT)
  if (item.message) {
    const res = await supabase.from('messages').insert({
      ...item.message, job_id: item.jobId, channel: 'sms', status: 'sent_from_phone',
    }).abortSignal(signal)
    return res.error?.code === '23505' ? null : outcome(res.status, res.error) // already logged on an earlier try
  }
  const patch = { ...item.patch }
  if (patch.crew_notes !== undefined && item.notesBase !== undefined) {
    const now = await supabase.from('jobs').select('crew_notes').eq('id', item.jobId).abortSignal(signal)
    if (now.error) return outcome(now.status, now.error)
    if (now.data[0]) patch.crew_notes = mergeNotes(item.notesBase, patch.crew_notes, now.data[0].crew_notes as string)
  }
  const res = await supabase.from('jobs').update(patch).eq('id', item.jobId).select('id').abortSignal(signal)
  if (res.error) return outcome(res.status, res.error)
  // No error but nothing changed: the visit is no longer this person's, or no longer exists.
  return res.data.length ? null : { refused: 'The office moved this visit to someone else or removed it.' }
}

async function sendPhoto(photo: PendingPhoto): Promise<Outcome> {
  const path = `${photo.companyId}/${photo.jobId}/${photo.id}.jpg`
  const up = await Promise.race([
    supabase.storage.from('job-photos').upload(path, photo.blob, { contentType: 'image/jpeg' }),
    new Promise<'timeout'>((resolve) => setTimeout(resolve, PHOTO_TIMEOUT, 'timeout')),
  ])
  if (up === 'timeout') return 'later'
  // "Already exists" = uploaded on an earlier try whose reply was lost.
  const upError = up.error as { message: string; status?: number; statusCode?: string } | null
  if (upError && upError.statusCode !== '409' && !/already exists/i.test(upError.message)) {
    return outcome(Number(upError.statusCode) || upError.status, upError)
  }
  const ins = await supabase.from('job_photos').insert({
    id: photo.id, company_id: photo.companyId, job_id: photo.jobId, path, kind: photo.kind, taken_at: photo.takenAt,
  }).abortSignal(AbortSignal.timeout(SEND_TIMEOUT))
  return ins.error?.code === '23505' ? null : outcome(ins.status, ins.error)
}

/** Wait longer after each refusal: 30 seconds, 1 minute, 2, 4, up to 15. */
const failed = (x: Unsent, reason: string) => ({
  attempts: x.attempts + 1, lastError: reason, nextTry: Date.now() + Math.min(30_000 * 2 ** x.attempts, 900_000),
})

let flushing: Promise<void> | null = null

/** Send queued changes and photos. Safe to call often; runs one at a time. */
export function flush(): Promise<void> {
  flushing ??= doFlush().catch(() => undefined).finally(() => {
    flushing = null
  })
  return flushing
}

/** The person tapped "Try again": don't wait for the next turn. */
export async function retryNow() {
  await flushing
  await Promise.all([db.outbox.toCollection().modify({ nextTry: 0 }), db.photos.toCollection().modify({ nextTry: 0 })])
  await flush()
}

async function doFlush() {
  if (!navigator.onLine) return
  const { data } = await supabase.auth.getSession()
  if (!data.session) return
  const userId = data.session.user.id
  const waiting = (x: Unsent) => (x.nextTry ?? 0) > Date.now()

  // Changes to one job must arrive in order, so one that is stuck holds back the rest for that job only.
  const held = new Set<string>()
  for (let last = 0; ;) {
    // Read one at a time: more may be added while this is sending.
    const item = (await myOutbox(userId)).find((x) => x.id! > last)
    if (!item) break
    last = item.id!
    if (held.has(item.jobId)) continue
    const result = waiting(item) ? 'wait' : await sendItem(item)
    if (result === 'later') return
    if (result === null) {
      delivered++
      await db.outbox.delete(item.id!)
    } else {
      held.add(item.jobId)
      if (result !== 'wait') await db.outbox.update(item.id!, failed(item, result.refused))
    }
  }

  for (const photo of await myPhotos(userId)) {
    if (waiting(photo)) continue
    const result = await sendPhoto(photo)
    if (result === 'later') return
    if (result === null) await db.photos.delete(photo.id)
    else await db.photos.update(photo.id, failed(photo, result.refused))
  }
}

/** Flush when the phone comes back online, when the app is reopened, and every 30 seconds. */
export function startSync() {
  // Ask the phone not to clear saved work when it runs low on space.
  void navigator.storage?.persist?.().catch(() => undefined)
  const run = () => void flush()
  const onVisible = () => document.visibilityState === 'visible' && run()
  window.addEventListener('online', run)
  document.addEventListener('visibilitychange', onVisible)
  const timer = window.setInterval(run, 30_000)
  run()
  return () => {
    window.removeEventListener('online', run)
    document.removeEventListener('visibilitychange', onVisible)
    window.clearInterval(timer)
  }
}

/** Shrink a camera photo to at most 1600px on the long side as JPEG (~200-400 KB). */
export async function compressImage(file: File, maxSide = 1600, quality = 0.8): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not process photo'))), 'image/jpeg', quality),
  )
}
