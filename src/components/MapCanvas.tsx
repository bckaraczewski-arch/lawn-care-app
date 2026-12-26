import { useEffect, useRef, useState, type RefObject } from 'react'
import { LngLatBounds, Map as MapLibre, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { MapView } from '../lib/mapView'
import type { Spot } from '../lib/geocode'
import type { JobStatus } from '../lib/types'
import Icon from './Icon'

// Loaded only when the map is on screen, so everyone else's download stays small.
setWorkerUrl(workerUrl)

const STYLE = 'https://tiles.openfreemap.org/styles/dark'

export interface MapStop extends Spot { id: string; number: string; status: JobStatus; label: string; /** Sideways nudge when stops share an address. */ nudge: number }
export interface MapLeg { from: Spot; to: Spot; color: string; past: boolean }
export interface MapHandle { center: () => Spot }

interface Props {
  stops: MapStop[]
  legs: MapLeg[]
  view: MapView
  selected: string | null
  onPick: (id: string) => void
  /** While someone is choosing a spot, the map stays where they drag it. */
  placing: boolean
  handleRef: RefObject<MapHandle | null>
  onFail: () => void
}

// The stock dark map is nearly black, so streets, parks and water are lifted to read outdoors on a phone.
const COLORS: [layer: RegExp, property: string, color: string][] = [
  [/^background$/, 'background-color', '#161B19'],
  [/^landuse_residential$/, 'fill-color', '#1A211D'],
  [/^(landcover_wood|landuse_park)$/, 'fill-color', '#1F3B29'],
  [/^water$/, 'fill-color', '#1F4557'],
  [/^waterway$/, 'line-color', '#1F4557'],
  [/^highway_(path|minor)$/, 'line-color', '#3A3E44'],
  [/^highway_major_(inner|subtle)$/, 'line-color', '#50555D'],
  [/^highway_motorway_(inner|subtle)$/, 'line-color', '#5F656E'],
  [/^highway_name/, 'text-color', '#C3C6CC'],
  [/^place_/, 'text-color', '#A9ADB5'],
]

async function loadStyle(): Promise<StyleSpecification> {
  const res = await fetch(STYLE)
  if (!res.ok) throw new Error(`map style: ${res.status}`)
  const style = await res.json() as StyleSpecification
  for (const layer of style.layers) {
    for (const [name, property, color] of COLORS) if (name.test(layer.id)) layer.paint = { ...layer.paint, [property]: color }
    // Its woodland texture isn't included with the style.
    if (layer.id === 'landcover_wood' && layer.paint) delete (layer.paint as Record<string, unknown>)['fill-pattern']
  }
  // Raised buildings, from the same map data. Added under the street names so those stay readable.
  const source = Object.keys(style.sources).find((k) => style.sources[k].type === 'vector')
  if (source && !style.layers.some((l) => l.type === 'fill-extrusion')) {
    const text = style.layers.findIndex((l) => l.id.startsWith('highway_name'))
    style.layers.splice(text < 0 ? style.layers.length : text, 0, {
      id: 'stops-buildings', type: 'fill-extrusion', source, 'source-layer': 'building', minzoom: 13,
      paint: {
        'fill-extrusion-color': '#6A6F78', 'fill-extrusion-opacity': 0.85,
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      },
    })
  }
  return style
}

const tiltOf = (v: MapView) => (v === '3d' ? { pitch: 52, bearing: -22 } : { pitch: 0, bearing: 0 })

export default function MapCanvas({ stops, legs, view, selected, onPick, placing, handleRef, onFail }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibre | null>(null)
  const pick = useRef(onPick)
  const fail = useRef(onFail)
  const latest = useRef({ stops, view })
  useEffect(() => {
    pick.current = onPick
    fail.current = onFail
    latest.current = { stops, view }
  })

  useEffect(() => {
    let live = true
    let made: MapLibre | undefined
    loadStyle().then((style) => {
      if (!live || !box.current) return
      const first = latest.current.stops[0]
      const m = made = new MapLibre({
        container: box.current, style, center: first ? [first.lng, first.lat] : [-98, 39], zoom: first ? 13 : 3,
        ...tiltOf(latest.current.view), maxPitch: 65, attributionControl: { compact: true },
      })
      m.on('load', () => {
        if (!live) return
        m.addSource('legs', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
        m.addLayer({
          id: 'legs', type: 'line', source: 'legs', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': ['case', ['get', 'past'], 0.4, 0.95] },
        })
        setMap(m)
      })
    }).catch(() => live && fail.current())
    return () => {
      live = false
      made?.remove()
    }
  }, [])

  useEffect(() => {
    handleRef.current = map && { center: () => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng } } }
    return () => {
      handleRef.current = null
    }
  }, [map, handleRef])

  useEffect(() => {
    void map?.getSource<GeoJSONSource>('legs')?.setData({
      type: 'FeatureCollection',
      features: legs.map((l) => ({
        type: 'Feature', properties: { color: l.color, past: l.past },
        geometry: { type: 'LineString', coordinates: [[l.from.lng, l.from.lat], [l.to.lng, l.to.lat]] },
      })),
    })
  }, [map, legs])

  useEffect(() => {
    if (!map) return
    const pins = stops.map((s) => {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = `map-pin status-${s.status}`
      const dot = document.createElement('b')
      dot.textContent = s.number
      el.append(dot)
      el.addEventListener('click', (e) => { e.stopPropagation(); pick.current(s.id) })
      const pin = new Marker({ element: el, anchor: 'bottom', offset: [s.nudge, 0] }).setLngLat([s.lng, s.lat]).addTo(map)
      // After addTo, which writes a label of its own.
      el.setAttribute('aria-label', s.label)
      el.setAttribute('aria-pressed', String(s.id === selected))
      if (s.id === selected) el.style.zIndex = '2'
      return pin
    })
    return () => pins.forEach((p) => p.remove())
  }, [map, stops, selected])

  // Shows every stop. Runs again when stops are added, hidden or tilted, not when one only changes status.
  const shown = stops.map((s) => s.id).sort().join()
  const [fits, setFits] = useState(0)
  useEffect(() => {
    if (!map) return
    const at = latest.current.stops
    if (placing || !at.length) { map.easeTo(tiltOf(view)); return }
    const bounds = at.reduce((b, s) => b.extend([s.lng, s.lat]), new LngLatBounds())
    map.fitBounds(bounds, { ...tiltOf(view), padding: { top: 70, bottom: 40, left: 36, right: 80 }, maxZoom: 16, duration: 700 })
    // Leaving placing mode should not move the map away from the spot just chosen.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [map, shown, view, fits])

  useEffect(() => {
    const s = latest.current.stops.find((x) => x.id === selected)
    if (map && s) map.easeTo({ center: [s.lng, s.lat], zoom: Math.max(map.getZoom(), 15.5), duration: 600 })
  }, [map, selected])

  return (
    <>
      <div ref={box} className="map-canvas" />
      {!map && <p className="map-note">Loading the map…</p>}
      {map && (
        <div className="map-tools">
          <button type="button" aria-label="Zoom in" onClick={() => map.zoomIn()}><Icon name="plus" /></button>
          <button type="button" aria-label="Zoom out" onClick={() => map.zoomOut()}><Icon name="minus" /></button>
          <button type="button" aria-label="Show every stop" onClick={() => setFits((n) => n + 1)}><Icon name="fit" /></button>
        </div>
      )}
    </>
  )
}
