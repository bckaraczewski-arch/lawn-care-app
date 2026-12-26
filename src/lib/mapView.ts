/** Each person's own choice for how the stops map opens, remembered on their device. */
export type MapView = '3d' | 'flat'

const KEY = 'mapView'

export function savedMapView(): MapView {
  try {
    return localStorage.getItem(KEY) === 'flat' ? 'flat' : '3d'
  } catch {
    return '3d'
  }
}

export function saveMapView(v: MapView) {
  try {
    localStorage.setItem(KEY, v)
  } catch { /* storage blocked: the map opens in 3D next time */ }
}
