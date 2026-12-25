import { useState, type FormEvent } from 'react'
import { useCompany } from '../../lib/company'
import { MENU } from '../../lib/settings'
import { STATUS_LABEL, type JobStatus } from '../../lib/types'
import { SaveBar, useSaver } from './parts'

const clean = (o: Record<string, string | undefined>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v?.trim() ?? '']).filter(([, v]) => v))

export default function Wording() {
  const { settings, save } = useCompany()
  const [menu, setMenu] = useState<Record<string, string | undefined>>(settings.menu ?? {})
  const [statuses, setStatuses] = useState<Record<string, string | undefined>>(settings.statuses ?? {})
  const saver = useSaver()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void saver.run(() => save({ menu: clean(menu), statuses: clean(statuses) }))
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>Menu</h2>
      <p className="muted small">Leave a box empty to use the standard word. Role names are under Roles and permissions.</p>
      <div className="grid2">
        {MENU.map((m) => (
          <label key={m.key}>{m.name}<input maxLength={14} placeholder={m.name} value={menu[m.key] ?? ''} onChange={(e) => { saver.touch(); setMenu({ ...menu, [m.key]: e.target.value }) }} /></label>
        ))}
      </div>
      <h2>Job statuses</h2>
      <div className="grid2">
        {(Object.keys(STATUS_LABEL) as JobStatus[]).map((s) => (
          <label key={s}>{STATUS_LABEL[s]}<input maxLength={20} placeholder={STATUS_LABEL[s]} value={statuses[s] ?? ''} onChange={(e) => { saver.touch(); setStatuses({ ...statuses, [s]: e.target.value }) }} /></label>
        ))}
      </div>
      <SaveBar saver={saver} />
    </form>
  )
}
