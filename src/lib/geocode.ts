import type { Property } from './types'

export interface Spot { lat: number; lng: number }

// The US Census geocoder is free, needs no account and covers US addresses only. Browsers can use it
// only by loading its answer as a script, so that script runs inside a sandboxed frame with no access
// to this app, its login or its data. All that comes back out is a message with the coordinates.
const FRAME = `<!doctype html><script>
addEventListener('message', (e) => {
  window.found = (data) => parent.postMessage({ data }, '*')
  const s = document.createElement('script')
  s.src = e.data
  s.onerror = () => parent.postMessage({ failed: true }, '*')
  document.head.append(s)
})
</` + 'script>'

/** Where an address is: a spot, or null when it isn't found. Throws when the lookup can't be reached. */
export async function findSpot(p: Pick<Property, 'address' | 'city' | 'state' | 'zip'>): Promise<Spot | null> {
  // A street with no town could be anywhere.
  if (!p.zip.trim() && !(p.city.trim() && p.state.trim())) return null
  const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?${new URLSearchParams({
    address: [p.address, p.city, `${p.state} ${p.zip}`.trim()].filter(Boolean).join(', '),
    benchmark: '4', format: 'jsonp', callback: 'found',
  })}`
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.hidden = true
  frame.srcdoc = FRAME
  let stop = () => {}
  try {
    const reply = await new Promise<{ data?: unknown }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out')), 15000)
      const hear = (e: MessageEvent) => {
        if (e.source !== frame.contentWindow) return
        if (e.data?.failed) reject(new Error('unreachable'))
        else resolve(e.data)
      }
      addEventListener('message', hear)
      stop = () => { clearTimeout(timer); removeEventListener('message', hear) }
      frame.onload = () => frame.contentWindow?.postMessage(url, '*')
      document.body.append(frame)
    })
    const result = (reply.data as { result?: { addressMatches?: { coordinates?: { x?: unknown; y?: unknown } }[] } } | undefined)?.result
    if (!result) throw new Error('unexpected answer')
    const at = result.addressMatches?.[0]?.coordinates
    const lng = Number(at?.x), lat = Number(at?.y)
    return at && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null
  } finally {
    stop()
    frame.remove()
  }
}
