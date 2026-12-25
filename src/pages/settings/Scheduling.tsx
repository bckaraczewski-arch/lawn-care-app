import { useState, type FormEvent } from 'react'
import Icon from '../../components/Icon'
import { useCompany } from '../../lib/company'
import { FREQUENCY_LABEL } from '../../lib/types'
import { SaveBar, useSaver } from './parts'

export default function Scheduling() {
  const { settings, save, weekStart, feature } = useCompany()
  const [week, setWeek] = useState(weekStart)
  const [hidden, setHidden] = useState(settings.hidden_repeats ?? [])
  const [repeats, setRepeats] = useState(() => (settings.repeats ?? []).map((r) => ({ name: r.name, days: String(r.days) })))
  const [reasons, setReasons] = useState((settings.skip_reasons ?? []).join('\n'))
  const saver = useSaver()
  const standard = Object.entries(FREQUENCY_LABEL)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void saver.run(async () => {
      const own = repeats.map((r) => ({ days: Number(r.days), name: r.name.trim() || `Every ${Number(r.days)} days` }))
      if (new Set(own.map((r) => r.days)).size < own.length) return 'Two of your repeat choices have the same number of days.'
      if (hidden.length === standard.length && !own.length) return 'Keep at least one repeat choice.'
      return save({ week_start: week, hidden_repeats: hidden, repeats: own, skip_reasons: [...new Set(reasons.split('\n').map((r) => r.trim()).filter(Boolean))] })
    })
  }
  const edit = (i: number, patch: Partial<(typeof repeats)[number]>) => { saver.touch(); setRepeats(repeats.map((r, j) => (j === i ? { ...r, ...patch } : r))) }

  return (
    <form className="card form" onSubmit={submit}>
      <label>Week starts on
        <select value={week} onChange={(e) => { saver.touch(); setWeek(Number(e.target.value)) }}>
          <option value={1}>Monday</option><option value={0}>Sunday</option><option value={6}>Saturday</option>
        </select>
      </label>

      {feature('recurring') && (
        <div className="field">
          <span>Repeat choices for recurring services</span>
          {standard.map(([key, label]) => (
            <label key={key} className="check">
              <input type="checkbox" checked={!hidden.includes(key)} onChange={(e) => { saver.touch(); setHidden(e.target.checked ? hidden.filter((h) => h !== key) : [...hidden, key]) }} />
              {label}
            </label>
          ))}
          {repeats.map((r, i) => (
            <div key={i} className="row repeat">
              <input aria-label="Name" placeholder={`Every ${r.days || '10'} days`} maxLength={40} value={r.name} onChange={(e) => edit(i, { name: e.target.value })} />
              <label className="days"><input type="number" min="1" max="366" step="1" required inputMode="numeric" value={r.days} onChange={(e) => edit(i, { days: e.target.value })} aria-label="Days between visits" /> days</label>
              <button type="button" className="link danger" onClick={() => { saver.touch(); setRepeats(repeats.filter((_, j) => j !== i)) }}>Remove</button>
            </div>
          ))}
          <div><button type="button" className="secondary" onClick={() => { saver.touch(); setRepeats([...repeats, { name: '', days: '' }]) }}><Icon name="plus" size={18} /> Add a repeat choice</button></div>
          <p className="muted small">Services already on a schedule keep it, even if you remove that choice here.</p>
        </div>
      )}

      <label>Reasons for skipping a job, one per line
        <textarea rows={4} value={reasons} placeholder={'Gate locked\nToo wet\nClient asked'} onChange={(e) => { saver.touch(); setReasons(e.target.value) }} />
        <span className="muted small">Crews pick one when they skip, and it lands in their notes. Leave empty to skip without a reason.</span>
      </label>
      <SaveBar saver={saver} />
    </form>
  )
}
