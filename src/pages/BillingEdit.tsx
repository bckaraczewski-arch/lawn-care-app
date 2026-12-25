import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { KIND_NAME, loadUnbilled, totals, type BillingDoc, type BillingLine, type DocKind, type UnbilledVisit } from '../lib/billing'
import { useCompany } from '../lib/company'
import { addDays, formatDay, money, today } from '../lib/dates'
import type { BillingDefaults } from '../lib/settings'
import { supabase } from '../lib/supabase'
import type { Service } from '../lib/types'

interface Line { key: string; description: string; qty: string; unit_price: string; service_id: string | null; job_id: string | null }
interface ClientOption { id: string; name: string; properties: { id: string; address: string }[] }

/** Everything the form starts from, gathered before it opens so typing is never overwritten. */
interface Start {
  kind: DocKind
  doc?: BillingDoc
  quoteId: string | null
  clientId: string
  propertyId: string
  due: string
  notes: string
  taxRate: string
  lines: Line[]
  clients: ClientOption[]
  services: Service[]
  allVisits: boolean
}

const line = (l: Partial<Line> = {}): Line => ({ key: crypto.randomUUID(), description: '', qty: '1', unit_price: '', service_id: null, job_id: null, ...l })
const fromSaved = (l: BillingLine): Line =>
  line({ description: l.description, qty: String(Number(l.qty)), unit_price: String(l.unit_price), service_id: l.service_id, job_id: l.job_id })
const fromService = (s: Service): Line => line({ description: s.name, unit_price: String(s.default_price), service_id: s.id })
const fromVisit = (v: UnbilledVisit): Line => line({
  description: `${v.services?.name ?? 'Visit'}, ${formatDay(v.scheduled_date, { month: 'short', day: 'numeric' })}, ${v.properties?.address}`,
  unit_price: String(v.price), service_id: v.service_id, job_id: v.id,
})

async function loadStart(companyId: string, id: string | undefined, params: URLSearchParams, defaults: BillingDefaults): Promise<Start | string> {
  const source = id ?? params.get('quote')
  const [c, s, d, l] = await Promise.all([
    supabase.from('clients').select('id, name, archived, properties(id, address)').eq('company_id', companyId).order('name'),
    supabase.from('services').select('*').eq('company_id', companyId).eq('active', true).order('sort_order').order('name'),
    source ? supabase.from('billing_docs').select('*').eq('id', source).eq('company_id', companyId).maybeSingle() : null,
    source ? supabase.from('billing_lines').select('*').eq('doc_id', source).order('position') : null,
  ])
  const failed = c.error ?? s.error ?? d?.error ?? l?.error
  if (failed) return failed.message
  const from = d?.data as BillingDoc | null | undefined
  if (source && !from) return 'That quote or invoice could not be found.'
  const doc = id ? from! : undefined
  const kind: DocKind = doc?.kind ?? (params.get('kind') === 'invoice' ? 'invoice' : 'quote')
  const clientId = from?.client_id ?? params.get('client') ?? ''
  const services = (s.data as Service[]) ?? []
  const clients = ((c.data as (ClientOption & { archived: boolean })[]) ?? []).filter((x) => !x.archived || x.id === clientId)
  const asked = services.find((x) => x.id === params.get('service'))
  const properties = clients.find((x) => x.id === clientId)?.properties ?? []
  const days = kind === 'invoice' ? defaults.due_days ?? 14 : defaults.valid_days ?? 30
  return {
    kind, doc, clients, services, clientId,
    quoteId: from && !doc ? from.id : null,
    propertyId: from?.property_id ?? params.get('property') ?? (!from && properties.length === 1 ? properties[0].id : ''),
    due: doc ? doc.due_date ?? '' : addDays(today(), days),
    notes: doc?.notes ?? (kind === 'invoice' ? defaults.invoice_note : defaults.quote_note) ?? '',
    taxRate: String(Number(from?.tax_rate ?? defaults.tax_rate ?? 0)),
    lines: from ? ((l?.data as BillingLine[]) ?? []).map(fromSaved) : asked ? [fromService(asked)] : [],
    allVisits: !from && params.get('visits') === 'all',
  }
}

export default function BillingEdit() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { companyId, settings } = useCompany()
  const [start, setStart] = useState<Start | string | null>(null)
  const search = params.toString()

  useEffect(() => {
    let live = true
    void loadStart(companyId, id, new URLSearchParams(search), settings.billing ?? {}).then((s) => live && setStart(s))
    return () => {
      live = false
    }
    // Reloading because the settings object changed would throw away what's been typed.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, id, search])

  if (start === null) return <div className="page"><p className="muted">Loading…</p></div>
  if (typeof start === 'string') return <div className="page"><p className="error" role="alert">{start}</p><Link to="/billing">Back to billing</Link></div>
  return <Editor key={`${id}${search}`} start={start} />
}

function Editor({ start }: { start: Start }) {
  const { kind, doc, clients, services } = start
  const navigate = useNavigate()
  const { companyId } = useCompany()
  const [clientId, setClientId] = useState(start.clientId)
  const [propertyId, setPropertyId] = useState(start.propertyId)
  const [issued, setIssued] = useState(doc?.issue_date ?? today())
  const [due, setDue] = useState(start.due)
  const [notes, setNotes] = useState(start.notes)
  const [taxRate, setTaxRate] = useState(start.taxRate)
  const [lines, setLines] = useState<Line[]>(start.lines)
  const [visits, setVisits] = useState<UnbilledVisit[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // A draft that saved but failed to send must be updated on the next try, not created again.
  const [saved, setSaved] = useState<{ id: string; version: number } | null>(doc ? { id: doc.id, version: doc.version } : null)

  const name = KIND_NAME[kind].toLowerCase()
  const sent = doc?.status === 'sent'
  const client = clients.find((c) => c.id === clientId)
  const sums = totals(lines, Number(taxRate) || 0)

  useEffect(() => {
    if (kind !== 'invoice' || !clientId) return
    let live = true
    void loadUnbilled(companyId, clientId).then((v) => {
      if (!live) return
      setVisits(v)
      if (start.allVisits && clientId === start.clientId) setLines((old) => (old.length ? old : v.map(fromVisit)))
    })
    return () => {
      live = false
    }
  }, [companyId, clientId, kind, start])

  function changeClient(next: string) {
    setClientId(next)
    const props = clients.find((c) => c.id === next)?.properties ?? []
    setPropertyId(props.length === 1 ? props[0].id : '')
    setVisits([])
    setLines(lines.filter((l) => !l.job_id))
  }

  const edit = (key: string, patch: Partial<Line>) => setLines(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const available = visits.filter((v) => !lines.some((l) => l.job_id === v.id))

  async function save(send: boolean) {
    if (!lines.length) return setError('Add at least one line.')
    setBusy(true)
    setError(null)
    const { data: id, error } = await supabase.rpc('save_billing_doc', {
      cid: companyId, did: saved?.id ?? null, expected_version: saved?.version ?? null,
      doc: {
        kind, client_id: clientId, property_id: propertyId || null, quote_id: start.quoteId,
        issue_date: issued, due_date: due || null, notes: notes.trim(), tax_rate: Number(taxRate) || 0,
      },
      lines: lines.map((l) => ({ description: l.description, qty: Number(l.qty), unit_price: Number(l.unit_price), service_id: l.service_id, job_id: l.job_id })),
    })
    if (error) {
      setBusy(false)
      return setError(sentence(error.message))
    }
    if (send) {
      const res = await supabase.rpc('send_billing_doc', { did: id })
      if (res.error) {
        setSaved({ id, version: saved ? saved.version + 1 : 1 })
        setBusy(false)
        return setError(`Saved as a draft, but not sent: ${res.error.message}`)
      }
    }
    navigate(`/billing/${id}`, { replace: true })
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const button = (e.nativeEvent as SubmitEvent).submitter
    void save(button?.getAttribute('value') === 'send')
  }

  return (
    <form className="page" onSubmit={submit}>
      <Link to={doc ? `/billing/${doc.id}` : '/billing'} className="back"><Icon name="chevronLeft" size={18} /> Back</Link>
      <h1>{doc ? `Edit ${name} ${doc.number}` : `New ${name}`}</h1>
      {sent && <p className="notice">The client can already see this {name}. Your changes show in their portal as soon as you save.</p>}

      <section className="card form">
        <div className="grid2">
          <label>Client
            <select required value={clientId} disabled={sent || start.quoteId !== null} onChange={(e) => changeClient(e.target.value)}>
              <option value="">Choose a client</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          {client && client.properties.length > 0 && (
            <label>Property
              <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
                <option value="">Not for one property</option>
                {client.properties.map((p) => <option key={p.id} value={p.id}>{p.address}</option>)}
              </select>
            </label>
          )}
          <label>Date<input type="date" required value={issued} onChange={(e) => setIssued(e.target.value)} /></label>
          <label>{kind === 'invoice' ? 'Due' : 'Good until'}<input type="date" min={issued} value={due} onChange={(e) => setDue(e.target.value)} /></label>
        </div>
      </section>

      {available.length > 0 && (
        <section className="card">
          <div className="row spread">
            <h2>Finished visits to bill</h2>
            <button type="button" className="link" onClick={() => setLines([...lines, ...available.map(fromVisit)])}>Add all {available.length}</button>
          </div>
          <ul className="list">
            {available.map((v) => (
              <li key={v.id}>
                <span>{formatDay(v.scheduled_date)} · <strong>{v.services?.name}</strong><span className="muted small"> · {v.properties?.address} · {money(v.price)}</span></span>
                <button type="button" className="link" onClick={() => setLines([...lines, fromVisit(v)])} aria-label={`Add ${v.services?.name} on ${formatDay(v.scheduled_date)}`}>Add</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card form">
        <h2>What it’s for</h2>
        {lines.length === 0 && <p className="muted small">Add a service{kind === 'invoice' ? ', a finished visit' : ''} or your own line.</p>}
        {lines.map((l, i) => (
          <div key={l.key} className="bill-line">
            <label className="what">Description<input required maxLength={300} value={l.description} onChange={(e) => edit(l.key, { description: e.target.value })} /></label>
            <label>Quantity<input type="number" required min="0.01" step="0.01" inputMode="decimal" value={l.qty} onChange={(e) => edit(l.key, { qty: e.target.value })} /></label>
            <label>Price ($)<input type="number" required step="0.01" value={l.unit_price} onChange={(e) => edit(l.key, { unit_price: e.target.value })} /></label>
            <span className="sum">{money(sums.amounts[i])}</span>
            <button type="button" className="link danger" onClick={() => setLines(lines.filter((x) => x.key !== l.key))} aria-label={`Remove ${l.description || 'line'}`}><Icon name="trash" size={18} /></button>
          </div>
        ))}
        <div className="row">
          <select value="" aria-label="Add a service" onChange={(e) => setLines([...lines, fromService(services.find((s) => s.id === e.target.value)!)])}>
            <option value="" disabled>Add a service…</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}, {money(s.default_price)}</option>)}
          </select>
          <button type="button" className="secondary" onClick={() => setLines([...lines, line()])}><Icon name="plus" size={16} /> Your own line</button>
        </div>
        <p className="muted small">For a discount, add your own line with a price below zero, like -10.</p>
      </section>

      <section className="card form">
        <label className="tax-rate">Sales tax (%)<input type="number" min="0" max="30" step="0.001" inputMode="decimal" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} /></label>
        <Totals subtotal={sums.subtotal} tax={sums.tax} taxRate={Number(taxRate) || 0} total={sums.total} />
        <label>Note to the client<textarea rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={kind === 'invoice' ? 'How to pay, for example: check to Green Lawns, or Venmo @greenlawns' : 'Anything the client should know'} /></label>
      </section>

      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        {sent ? <button className="accent" disabled={busy}>Save changes</button> : (
          <>
            <button className="accent" value="send" disabled={busy}><Icon name="send" size={18} /> Send to client</button>
            <button className="secondary" value="draft" disabled={busy}>Save draft</button>
          </>
        )}
      </div>
    </form>
  )
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function Totals({ subtotal, tax, taxRate, total, paid = 0 }: { subtotal: number; tax: number; taxRate: number; total: number; paid?: number }) {
  return (
    <dl className="totals">
      {taxRate > 0 && <><dt>Subtotal</dt><dd>{money(subtotal)}</dd><dt>Tax ({Number(taxRate)}%)</dt><dd>{money(tax)}</dd></>}
      <dt className="grand">Total</dt><dd className="grand">{money(total)}</dd>
      {paid > 0 && <><dt>Paid</dt><dd>−{money(paid)}</dd><dt className="grand">Balance due</dt><dd className="grand">{money(total - paid)}</dd></>}
    </dl>
  )
}
