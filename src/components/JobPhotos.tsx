import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

interface PhotoRow { id: string; path: string; kind: string; taken_at: string }

/** Uploaded photos for a job, shown to owners and the assigned crew member. */
export default function JobPhotos({ jobId, refreshKey = 0 }: { jobId: string; refreshKey?: number }) {
  const [photos, setPhotos] = useState<(PhotoRow & { url: string })[]>([])

  useEffect(() => {
    let live = true
    ;(async () => {
      const { data } = await supabase.from('job_photos').select('id, path, kind, taken_at').eq('job_id', jobId).order('taken_at')
      const rows = (data as PhotoRow[]) ?? []
      if (!rows.length) return live && setPhotos([])
      const { data: signed } = await supabase.storage.from('job-photos').createSignedUrls(rows.map((r) => r.path), 3600)
      if (!live) return
      setPhotos(rows.map((r, i) => ({ ...r, url: signed?.[i]?.signedUrl ?? '' })).filter((r) => r.url))
    })()
    return () => {
      live = false
    }
  }, [jobId, refreshKey])

  if (!photos.length) return null
  return (
    <div className="photos">
      {photos.map((p) => (
        <a key={p.id} href={p.url} target="_blank" rel="noreferrer" title={`${p.kind} · ${new Date(p.taken_at).toLocaleString()}`}>
          <img src={p.url} alt={`${p.kind} photo`} loading="lazy" />
          <span className="tag">{p.kind}</span>
        </a>
      ))}
    </div>
  )
}
