import Dexie, { type EntityTable } from 'dexie'
import { addDays, today } from './dates'
import { supabase } from './supabase'
import { CREW_JOB_SELECT, type CrewJobRow, type JobRow } from './types'

/**
 * Crew offline store.
 * - `jobs`: the crew member's jobs for today and tomorrow, cached on the phone.
 * - `outbox`: changes made on the phone, sent to the server in order when online.
 * - `photos`: pictures waiting to upload.
 */
export interface OutboxItem {
  id?: number
  jobId: string
  patch: Partial<Pick<JobRow, 'status' | 'crew_notes' | 'started_at' | 'completed_at'>>
  /** When set, this item logs a text sent from the phone instead of changing the job. */
  message?: { id: string; company_id: string; client_id: string; kind: string; to_address: string; body: string; created_at: string }
  createdAt: number
  attempts: number
  lastError?: string
}

export interface PendingPhoto {
  id: string
  companyId: string
  jobId: string
  kind: 'before' | 'after' | 'issue'
  blob: Blob
  takenAt: string
  attempts: number
  lastError?: string
}

export interface CachedJob extends CrewJobRow {
  ownerUserId: string
}

class OfflineDB extends Dexie {
  jobs!: EntityTable<CachedJob, 'id'>
  outbox!: EntityTable<OutboxItem, 'id'>
  photos!: EntityTable<PendingPhoto, 'id'>
  constructor() {
    super('lawncare-offline')
    this.version(1).stores({
      jobs: 'id, ownerUserId, scheduled_date',
      outbox: '++id, jobId, createdAt',
      photos: 'id, jobId',
    })
  }
}

export const db = new OfflineDB()

/** Pull the crew member's jobs (their own and their teams') for today and tomorrow into the phone. Local unsent edits win. */
export async function refreshCrewJobs(userId: string, companyId: string) {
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
  await db.transaction('rw', db.jobs, db.outbox, async () => {
    const pending = await db.outbox.toArray()
    const merged = rows.map((r) => {
      const local = pending.filter((p) => p.jobId === r.id).reduce((acc, p) => ({ ...acc, ...p.patch }), {})
      return { ...r, ...local, ownerUserId: userId }
    })
    const keep = new Set(rows.map((r) => r.id))
    const stale = (await db.jobs.where('ownerUserId').equals(userId).toArray()).filter(
      (j) => !keep.has(j.id) && !pending.some((p) => p.jobId === j.id),
    )
    await db.jobs.bulkDelete(stale.map((j) => j.id))
    await db.jobs.bulkPut(merged)
  })
}

/** Change a job on the phone right away and queue the change for the server. */
export async function updateJobOffline(jobId: string, patch: OutboxItem['patch']) {
  await db.transaction('rw', db.jobs, db.outbox, async () => {
    await db.jobs.update(jobId, patch)
    await db.outbox.add({ jobId, patch, createdAt: Date.now(), attempts: 0 })
  })
  void flush()
}

/** Record that a text was sent from this phone (synced to the client's message history). */
export async function logSmsOffline(m: { jobId: string; companyId: string; clientId: string; kind: string; to: string; body: string }) {
  await db.outbox.add({
    jobId: m.jobId,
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

const isNetworkError = (e: { message?: string } | null) =>
  !navigator.onLine || /fetch|network|load failed/i.test(e?.message ?? '')

let flushing: Promise<void> | null = null

/** Send queued changes and photos. Safe to call often; runs one at a time. */
export function flush(): Promise<void> {
  if (flushing) return flushing
  flushing = doFlush().finally(() => {
    flushing = null
  })
  return flushing
}

async function doFlush() {
  if (!navigator.onLine) return
  const { data } = await supabase.auth.getSession()
  if (!data.session) return

  for (const item of await db.outbox.orderBy('createdAt').toArray()) {
    let error
    if (item.message) {
      const res = await supabase.from('messages').insert({
        ...item.message, job_id: item.jobId, channel: 'sms', status: 'sent_from_phone',
      })
      error = res.error?.code === '23505' ? null : res.error // already logged on an earlier try
    } else {
      error = (await supabase.from('jobs').update(item.patch).eq('id', item.jobId)).error
    }
    if (!error) {
      await db.outbox.delete(item.id!)
    } else if (isNetworkError(error)) {
      return // still offline; try again later, keeping order
    } else {
      // The server refused it (e.g. job reassigned). Keep it visible for a few tries, then drop.
      const attempts = item.attempts + 1
      if (attempts >= 5) await db.outbox.delete(item.id!)
      else await db.outbox.update(item.id!, { attempts, lastError: error.message })
    }
  }

  for (const photo of await db.photos.toArray()) {
    const path = `${photo.companyId}/${photo.jobId}/${photo.id}.jpg`
    const up = await supabase.storage.from('job-photos').upload(path, photo.blob, { contentType: 'image/jpeg', upsert: true })
    let err: { message: string } | null = up.error
    if (!err) {
      const ins = await supabase.from('job_photos').insert({
        id: photo.id, company_id: photo.companyId, job_id: photo.jobId, path, kind: photo.kind, taken_at: photo.takenAt,
      })
      // 23505 = already saved on an earlier try whose reply was lost.
      err = ins.error && ins.error.code !== '23505' ? ins.error : null
    }
    if (!err) await db.photos.delete(photo.id)
    else if (isNetworkError(err)) return
    else await db.photos.update(photo.id, { attempts: photo.attempts + 1, lastError: err.message })
  }
}

/** Flush when the phone comes back online, when the app is reopened, and every 30 seconds. */
export function startSync() {
  const run = () => void flush()
  window.addEventListener('online', run)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && run())
  const timer = window.setInterval(run, 30_000)
  run()
  return () => {
    window.removeEventListener('online', run)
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
