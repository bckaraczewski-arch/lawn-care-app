import { useEffect } from 'react'
import { revealApp } from '../lib/splash'

/** Rendered by every screen worth opening on: tells the opening animation it can leave. */
export default function Ready() {
  useEffect(revealApp, [])
  return null
}
