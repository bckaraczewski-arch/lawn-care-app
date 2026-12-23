import { useState, type CSSProperties, type PointerEvent } from 'react'

interface Point { label: string; short: string; value: number }
interface Props {
  points: Point[]
  /** Describes the line for screen readers, e.g. "Earned per day". */
  title: string
  format: (n: number) => string
  height?: number
  color?: string
  /** Small version for cards: no day labels and no hover readout. */
  mini?: boolean
}

/** A single trend line. Hover or drag across it to read each day. */
export default function Trend({ points, title, format, height = 84, color = 'var(--green)', mini = false }: Props) {
  const [at, setAt] = useState<number | null>(null)
  const max = Math.max(...points.map((p) => p.value))
  const flat = max <= 0
  const x = (i: number) => (i / (points.length - 1)) * 100
  const y = (v: number) => (flat ? 98 : 98 - (v / max) * 94)
  const stroke = flat ? '#5A5A60' : color
  const summary = `${title}: ${points.map((p) => `${p.label} ${format(p.value)}`).join(', ')}`

  function onMove(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - box.left) / box.width) * (points.length - 1))
    setAt(Math.min(points.length - 1, Math.max(0, i)))
  }

  const last = points.length - 1
  const shown = at ?? last
  return (
    <div
      className="trend"
      style={{ '--h': `${height}px`, '--c': stroke } as CSSProperties}
      role="img"
      aria-label={summary}
      onPointerMove={mini ? undefined : onMove}
      onPointerDown={mini ? undefined : onMove}
      onPointerLeave={() => setAt(null)}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {!mini && (
        <>
          {at !== null && <span className="dot" style={{ left: `${x(shown)}%`, top: (y(points[shown].value) / 100) * height }} />}
          {at !== null && (
            <span className="tip" style={{ left: `${x(at)}%`, '--tx': at === 0 ? '0%' : at === last ? '-100%' : '-50%' } as CSSProperties}>
              {points[at].label} {format(points[at].value)}
            </span>
          )}
          <div className="days" aria-hidden>{points.map((p, i) => <span key={p.label} className={i === shown ? 'on' : ''} style={{ left: `${x(i)}%`, '--tx': i === 0 ? '0%' : i === last ? '-100%' : '-50%' } as CSSProperties}>{p.short}</span>)}</div>
        </>
      )}
    </div>
  )
}
