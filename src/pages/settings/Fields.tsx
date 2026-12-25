import { useCallback, useEffect, useState, type FormEvent } from 'react'
import Icon from '../../components/Icon'
import { useCompany } from '../../lib/company'
import { supabase } from '../../lib/supabase'
import type { CustomField } from '../../lib/types'
import { SaveBar, Toggle, useSaver } from './parts'

const ENTITIES: { key: CustomField['entity']; name: string; example: string }[] = [
  { key: 'client', name: 'Clients', example: 'How they found us' },
  { key: 'property', name: 'Properties', example: 'Mowing height' },
  { key: 'job', name: 'Jobs', example: 'Bags of mulch' },
]
const KINDS: Record<CustomField['kind'], string> = { text: 'Text', number: 'Number', date: 'Date', choice: 'Pick from a list', yesno: 'Yes or no' }

export default function Fields() {
  const { companyId } = useCompany()
  const [fields, setFields] = useState<CustomField[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('custom_fields').select('*').eq('company_id', companyId).order('sort_order').order('created_at')
    setError(error?.message ?? null)
    setFields((data as CustomField[]) ?? [])
  }, [companyId])
  useEffect(() => {
    void load()
  }, [load])
  const done = () => { setEditing(null); void load() }

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {ENTITIES.map((en) => (
        <section key={en.key} className="card">
          <h2>{en.name}</h2>
          <ul className="list">
            {fields.filter((f) => f.entity === en.key).map((f) => editing === f.id ? (
              <li key={f.id} className="block"><FieldForm field={f} entity={en.key} example={en.example} onDone={done} /></li>
            ) : (
              <li key={f.id}>
                <span>{f.label}<span className="muted small"> · {KINDS[f.kind]}{f.crew_can_see && ', crew can see'}</span></span>
                <button className="link" onClick={() => setEditing(f.id)} aria-label={`Edit ${f.label}`}>Edit</button>
              </li>
            ))}
          </ul>
          {editing === en.key
            ? <FieldForm entity={en.key} example={en.example} onDone={done} />
            : <button className="secondary" style={{ marginTop: '0.7rem' }} onClick={() => setEditing(en.key)}><Icon name="plus" size={18} /> Add field</button>}
        </section>
      ))}
    </>
  )
}

function FieldForm({ field, entity, example, onDone }: { field?: CustomField; entity: CustomField['entity']; example: string; onDone: () => void }) {
  const { companyId } = useCompany()
  const [form, setForm] = useState({ label: field?.label ?? '', kind: field?.kind ?? ('text' as CustomField['kind']), options: field?.options.join('\n') ?? '', crew_can_see: field?.crew_can_see ?? false })
  const [confirming, setConfirming] = useState(false)
  const saver = useSaver()

  async function submit(e: FormEvent) {
    e.preventDefault()
    const row = {
      label: form.label.trim(), kind: form.kind, crew_can_see: form.crew_can_see,
      options: form.kind === 'choice' ? [...new Set(form.options.split('\n').map((o) => o.trim()).filter(Boolean))] : [],
    }
    const ok = await saver.run(async () => (field
      ? await supabase.from('custom_fields').update(row).eq('id', field.id)
      : await supabase.from('custom_fields').insert({ ...row, company_id: companyId, entity })).error?.message)
    if (ok) onDone()
  }

  return (
    <form className="form subcard" onSubmit={submit}>
      <div className="grid2">
        <label>Field name<input required maxLength={60} value={form.label} placeholder={example} onChange={(e) => setForm({ ...form, label: e.target.value })} /></label>
        <label>Type
          {/* Changing the type later could leave answers that no longer fit, so it is set once. */}
          <select value={form.kind} disabled={!!field} onChange={(e) => setForm({ ...form, kind: e.target.value as CustomField['kind'] })}>
            {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      </div>
      {form.kind === 'choice' && <label>Choices, one per line<textarea required rows={4} value={form.options} onChange={(e) => setForm({ ...form, options: e.target.value })} /></label>}
      <Toggle name="Show it to the crew" help="Appears on their stop." on={form.crew_can_see} onChange={(crew_can_see) => setForm({ ...form, crew_can_see })} />
      {confirming && <p className="notice">Deleting this field also deletes every answer saved in it.</p>}
      <SaveBar saver={saver} label={field ? 'Save' : 'Add field'}>
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
        {field && (
          <button type="button" className="link danger push" onClick={async () => {
            if (!confirming) return setConfirming(true)
            if (await saver.run(async () => (await supabase.from('custom_fields').delete().eq('id', field.id)).error?.message)) onDone()
          }}>{confirming ? 'Delete field and answers' : 'Delete'}</button>
        )}
      </SaveBar>
    </form>
  )
}
