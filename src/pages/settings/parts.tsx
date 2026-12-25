import { useState, type ReactNode } from 'react'
import Icon from '../../components/Icon'

/** A labelled on/off switch. */
export function Toggle({ name, help, on, onChange, disabled }: { name: string; help?: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`toggle ${disabled ? 'off' : ''}`}>
      <span><span>{name}</span>{help && <span className="muted small">{help}</span>}</span>
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

/** Runs a save and keeps the button, "Saved" note and error message in step. */
export function useSaver() {
  const [state, setState] = useState<{ busy: boolean; saved: boolean; error: string | null }>({ busy: false, saved: false, error: null })
  return {
    ...state,
    /** Call when something is edited, so "Saved" doesn't linger. */
    touch: () => state.saved && setState({ busy: false, saved: false, error: null }),
    run: async (save: () => Promise<string | null | undefined>) => {
      setState({ busy: true, saved: false, error: null })
      const error = (await save()) ?? null
      setState({ busy: false, saved: !error, error })
      return !error
    },
  }
}

export function SaveBar({ saver, label = 'Save', children }: { saver: ReturnType<typeof useSaver>; label?: string; children?: ReactNode }) {
  return (
    <>
      {saver.error && <p className="error" role="alert">{saver.error}</p>}
      <div className="row">
        <button className="accent" disabled={saver.busy}>{saver.busy ? 'Saving…' : label}</button>
        {children}
        {saver.saved && <span className="muted small" role="status">Saved</span>}
      </div>
    </>
  )
}

export function move<T>(list: T[], from: number, by: number): T[] {
  const next = list.slice()
  next.splice(from + by, 0, ...next.splice(from, 1))
  return next
}

export function MoveButtons({ name, index, count, onMove }: { name: string; index: number; count: number; onMove: (by: number) => void }) {
  return (
    <span className="movers">
      <button type="button" className="link" disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Move ${name} up`}><Icon name="up" size={18} /></button>
      <button type="button" className="link" disabled={index === count - 1} onClick={() => onMove(1)} aria-label={`Move ${name} down`}><Icon name="down" size={18} /></button>
    </span>
  )
}

const COLORS = ['#FF4D00', '#F2B33D', '#3ECF6E', '#1FA8A0', '#3B9EFF', '#7C6CFF', '#E85DA8', '#E5484D']

/** Eight ready colors plus the device's own color picker. */
export function ColorPicker({ value, onChange, label }: { value: string | null; onChange: (hex: string) => void; label: string }) {
  const known = COLORS.some((c) => c === value?.toUpperCase())
  return (
    <div className="colors" role="group" aria-label={label}>
      {COLORS.map((c) => (
        <button key={c} type="button" className="swatch" style={{ background: c }} aria-pressed={c === value?.toUpperCase()} aria-label={`Color ${c}`} onClick={() => onChange(c)} />
      ))}
      <label className={`swatch custom ${value && !known ? 'on' : ''}`} title="Pick any color" style={value && !known ? { background: value } : undefined}>
        <span className="sr-only">Pick any color</span>
        <Icon name="plus" size={16} />
        <input type="color" value={value ?? COLORS[0]} onChange={(e) => onChange(e.target.value.toUpperCase())} />
      </label>
    </div>
  )
}
