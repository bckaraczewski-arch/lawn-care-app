import { useEffect, useRef, useState } from 'react'
import { revealed } from './splash'

/** Rolls a number up to its value when it first loads or changes. Waits for the opening animation. */
export function useCountUp(value: number, ms = 900) {
  const [shown, setShown] = useState(0)
  const current = useRef(0)

  useEffect(() => {
    let raf = 0
    let live = true
    const from = current.current
    const show = (n: number) => { current.current = n; setShown(n) }
    void revealed.then(() => {
      if (!live || from === value) return
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return show(value)
      const t0 = performance.now()
      const step = (t: number) => {
        const p = Math.min(1, Math.max(0, (t - t0) / ms))
        show(p === 1 ? value : from + (value - from) * (1 - (1 - p) ** 4))
        if (p < 1) raf = requestAnimationFrame(step)
      }
      raf = requestAnimationFrame(step)
    })
    return () => {
      live = false
      cancelAnimationFrame(raf)
    }
  }, [value, ms])

  return shown
}
