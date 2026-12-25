import { useState, type FormEvent } from 'react'
import { useCompany } from '../../lib/company'
import type { BillingDefaults } from '../../lib/settings'
import { SaveBar, useSaver } from './parts'

type Form = Record<keyof BillingDefaults, string>

/** What new quotes and invoices start with. Ones already made don't change. */
export default function Billing() {
  const { settings, save } = useCompany()
  const b = settings.billing ?? {}
  const [form, setForm] = useState<Form>({
    tax_rate: String(b.tax_rate ?? 0), due_days: String(b.due_days ?? 14), valid_days: String(b.valid_days ?? 30),
    invoice_note: b.invoice_note ?? '', quote_note: b.quote_note ?? '',
    invoice_start: String(b.invoice_start ?? ''), quote_start: String(b.quote_start ?? ''),
  })
  const saver = useSaver()
  const set = (k: keyof Form) => (e: { target: { value: string } }) => { saver.touch(); setForm({ ...form, [k]: e.target.value }) }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void saver.run(() => save({ billing: {
      tax_rate: Number(form.tax_rate) || 0, due_days: Number(form.due_days) || 0, valid_days: Number(form.valid_days) || 0,
      invoice_note: form.invoice_note.trim(), quote_note: form.quote_note.trim(),
      ...(form.invoice_start && { invoice_start: Number(form.invoice_start) }),
      ...(form.quote_start && { quote_start: Number(form.quote_start) }),
    } }))
  }

  return (
    <form className="card form" onSubmit={submit}>
      <p className="muted small">New quotes and invoices start with these. You can change them each time, and ones you already made stay as they are.</p>
      <label>Sales tax (%)<input type="number" min="0" max="30" step="0.001" inputMode="decimal" value={form.tax_rate} onChange={set('tax_rate')} />
        <span className="muted small">Whether lawn care is taxed depends on your state. Leave it at 0 if you don’t charge tax.</span>
      </label>
      <h2>Invoices</h2>
      <div className="grid2">
        <label>Days until payment is due<input type="number" required min="0" max="365" value={form.due_days} onChange={set('due_days')} /></label>
        <label>Start numbering at<input type="number" min="1" max="99999999" value={form.invoice_start} onChange={set('invoice_start')} placeholder="1" /></label>
      </div>
      <label>How to pay you<textarea rows={3} maxLength={2000} value={form.invoice_note} onChange={set('invoice_note')} placeholder="Check to Green Lawns, or Venmo @greenlawns. Thank you!" /></label>
      <h2>Quotes</h2>
      <div className="grid2">
        <label>Days a quote is good for<input type="number" required min="0" max="365" value={form.valid_days} onChange={set('valid_days')} /></label>
        <label>Start numbering at<input type="number" min="1" max="99999999" value={form.quote_start} onChange={set('quote_start')} placeholder="1" /></label>
      </div>
      <label>Note on every quote<textarea rows={3} maxLength={2000} value={form.quote_note} onChange={set('quote_note')} /></label>
      <SaveBar saver={saver} />
    </form>
  )
}
