import { useEffect, useState } from 'react'
import { useCompany } from '../lib/company'
import { formatDay } from '../lib/dates'
import { supabase } from '../lib/supabase'
import type { CustomField, CustomValue } from '../lib/types'

type Entity = CustomField['entity']
export type Answers = Record<string, string>
export const toAnswers = (rows?: CustomValue[] | null): Answers => Object.fromEntries((rows ?? []).map((v) => [v.field_id, v.value]))

/** The questions the owner added for clients, properties or jobs. */
export function useCustomFields(entity: Entity) {
  const { companyId } = useCompany()
  const [fields, setFields] = useState<CustomField[]>([])
  useEffect(() => {
    let live = true
    void supabase.from('custom_fields').select('*').eq('company_id', companyId).eq('entity', entity).order('sort_order').order('created_at')
      .then(({ data }) => live && setFields((data as CustomField[]) ?? []))
    return () => {
      live = false
    }
  }, [companyId, entity])
  return fields
}

/** Saves answers for one record. Blank answers are removed. Returns an error message, or null. */
export async function saveAnswers(companyId: string, entity: Entity, recordId: string, fields: CustomField[], answers: Answers) {
  const column = `${entity}_id`
  const filled = fields.filter((f) => answers[f.id]?.trim())
  const blank = fields.filter((f) => !answers[f.id]?.trim()).map((f) => f.id)
  if (filled.length) {
    const { error } = await supabase.from('custom_values').upsert(
      filled.map((f) => ({ company_id: companyId, field_id: f.id, [column]: recordId, value: answers[f.id].trim() })),
      { onConflict: `field_id,${column}` },
    )
    if (error) return error.message
  }
  if (blank.length) {
    const { error } = await supabase.from('custom_values').delete().eq(column, recordId).in('field_id', blank)
    if (error) return error.message
  }
  return null
}

export function CustomInputs({ fields, answers, onChange }: { fields: CustomField[]; answers: Answers; onChange: (a: Answers) => void }) {
  if (!fields.length) return null
  return (
    <div className="grid2">
      {fields.map((f) => {
        const props = { value: answers[f.id] ?? '', onChange: (e: { target: { value: string } }) => onChange({ ...answers, [f.id]: e.target.value }) }
        const options = f.kind === 'yesno' ? ['Yes', 'No'] : f.options
        return (
          <label key={f.id}>{f.label}
            {f.kind === 'choice' || f.kind === 'yesno' ? (
              <select {...props}>
                <option value="">Not set</option>
                {[...new Set([...options, props.value].filter(Boolean))].map((o) => <option key={o}>{o}</option>)}
              </select>
            ) : (
              <input type={f.kind} step={f.kind === 'number' ? 'any' : undefined} maxLength={1000} {...props} />
            )}
          </label>
        )
      })}
    </div>
  )
}

export function CustomAnswers({ fields, answers }: { fields: CustomField[]; answers: Answers }) {
  const shown = fields.filter((f) => answers[f.id])
  if (!shown.length) return null
  return (
    <dl className="facts">
      {shown.map((f) => (
        <div key={f.id}><dt>{f.label}</dt><dd>{f.kind === 'date' ? formatDay(answers[f.id], { month: 'short', day: 'numeric', year: 'numeric' }) : answers[f.id]}</dd></div>
      ))}
    </dl>
  )
}
