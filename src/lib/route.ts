import type { Job } from './types'

type Stop = Pick<Job, 'id' | 'route_order' | 'created_at'>

/** Stops in the order the office set. Ones without a place yet (0) come last, oldest first. */
export const byRoute = (a: Stop, b: Stop) =>
  (a.route_order || 1e6) - (b.route_order || 1e6) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)
