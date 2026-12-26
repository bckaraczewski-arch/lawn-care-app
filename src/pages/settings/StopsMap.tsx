import { useState } from 'react'
import MapViewSwitch from '../../components/MapViewSwitch'
import { savedMapView, saveMapView, type MapView } from '../../lib/mapView'

/** The same choice as the switch on the map itself. */
export default function StopsMapSettings() {
  const [view, setView] = useState(savedMapView)
  function change(v: MapView) {
    setView(v)
    saveMapView(v)
  }
  return (
    <section className="card form">
      <div className="row spread nowrap"><strong>Open the map in</strong><MapViewSwitch view={view} onChange={change} /></div>
      <p className="muted small">This is your own choice, saved on this device. You can also switch on the map itself.</p>
    </section>
  )
}
