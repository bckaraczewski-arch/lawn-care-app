import type { MapView } from '../lib/mapView'

export default function MapViewSwitch({ view, onChange }: { view: MapView; onChange: (v: MapView) => void }) {
  return (
    <div className="tabs map-switch" role="group" aria-label="Map view">
      {([['3d', '3D'], ['flat', 'Flat']] as const).map(([v, name]) => (
        <button key={v} type="button" className={view === v ? 'active' : ''} aria-pressed={view === v} onClick={() => onChange(v)}>{name}</button>
      ))}
    </div>
  )
}
