import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { DocBadge } from '../components/BillingSummary'
import Icon from '../components/Icon'
import JobDialog from '../components/JobDialog'
import PortalInvite from '../components/PortalInvite'
import Sheet from '../components/Sheet'
import { KIND_NAME, METHOD_LABEL, balance, isLate, newDocLink, paidLine, type BillingDoc as Doc, type BillingLine, type Payment, type PaymentMethod } from '../lib/billing'
import { useCompany } from '../lib/company'
import { formatDay, money, today } from '../lib/dates'
import { smsHref } from '../lib/messages'
import { supabase } from '../lib/supabase'
import type { Client } from '../lib/types'
import { useCompanyLookups } from '../lib/useCompanyData'
import { Totals } from './BillingEdit'

type FullDoc = Doc & {
  clients: Client | null
  properties: { address: string; city: string; state: string; zip: string } | null
  billing_lines: BillingLine[]
  billing_payments: Payment[]
}
type Step = 'approve' | 'decline' | 'cancel' | 'delete' | 'pay' | 'book' | { remove: Payment }

const longDay = (d: string) => formatDay(d, { month: 'long', day: 'numeric', year: 'numeric' })

/** One quote or invoice, as the client sees it, with the steps this person can take. */
export default function BillingDoc() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { name: company, role, can, settings, menuLabel } = useCompany()
  const forClient = role === 'client'
  const manages = can('manage_billing')
  const [doc, setDoc] = useState<FullDoc | null>(null)
  const [phone, setPhone] = useState<string | null>(null)
  const [invoices, setInvoices] = useState<{ id: string; number: number }[]>([])
  const [visits, setVisits] = useState<{ id: string; scheduled_date: string }[]>([])
  const [inPortal, setInPortal] = useState(true)
  const [step, setStep] = useState<Step | null>(null)
  const [error, setError] = useState<string | null>(null)
  const close = useCallback(() => setStep(null), [])

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('billing_docs')
      .select('*, clients(*), properties(address, city, state, zip), billing_lines(*), billing_payments(*)')
      .eq('id', id).order('position', { referencedTable: 'billing_lines' }).order('paid_on', { referencedTable: 'billing_payments' }).maybeSingle()
    if (error || !data) return setError(error?.message ?? 'This quote or invoice could not be found.')
    const d = data as unknown as FullDoc
    setDoc(d)
    const [co, inv, login, booked] = await Promise.all([
      supabase.from('companies').select('phone').eq('id', d.company_id).single(),
      d.kind === 'quote' ? supabase.from('billing_docs').select('id, number').eq('quote_id', d.id).neq('status', 'void').order('number') : null,
      forClient ? null : supabase.from('memberships').select('user_id').eq('company_id', d.company_id).eq('client_id', d.client_id).limit(1),
      d.kind === 'quote' ? supabase.from('jobs').select('id, scheduled_date').eq('quote_id', d.id).neq('status', 'canceled').order('scheduled_date') : null,
    ])
    setPhone(co.data?.phone ?? null)
    setInvoices(inv?.data ?? [])
    setVisits(booked?.data ?? [])
    setInPortal(!login || (login.data?.length ?? 0) > 0)
  }, [id, forClient])

  useEffect(() => {
    void load()
  }, [load])

  /** Runs one database step, then shows the result. Returns the error so an open sheet can show it. */
  async function run(fn: string, args: Record<string, unknown>) {
    const { error } = await supabase.rpc(fn, args)
    await load()
    if (error) return error.message.charAt(0).toUpperCase() + error.message.slice(1)
    setStep(null)
    return null
  }

  if (!doc) return <div className="page">{error ? <><p className="error" role="alert">{error}</p><Link to="/billing">Back to billing</Link></> : <p className="muted">Loading…</p>}</div>

  const kind = KIND_NAME[doc.kind]
  const lower = kind.toLowerCase()
  const logo = settings.logo?.startsWith('data:image/') ? settings.logo : null
  const late = isLate(doc)
  const answerable = doc.kind === 'quote' && doc.status === 'sent' && (manages || (forClient && !late))
  const owes = doc.kind === 'invoice' && doc.status === 'sent'
  const editable = manages && (doc.status === 'draft' || doc.status === 'declined' || (doc.status === 'sent' && Number(doc.amount_paid) === 0))
  const link = `${window.location.origin}${import.meta.env.BASE_URL}billing/${doc.id}`
  const text = `Hi ${doc.clients?.name.split(' ')[0]}, your ${lower} from ${company} is ready: ${link}`

  return (
    <div className="page billing-doc">
      <Link to={doc.kind === 'quote' && !forClient ? '/billing?tab=quotes' : '/billing'} className="back no-print"><Icon name="chevronLeft" size={18} /> {forClient ? 'Billing' : menuLabel('billing')}</Link>

      {doc.kind === 'quote' && doc.responded_at && (
        <p className="notice no-print">
          {doc.status === 'approved' ? 'Approved' : 'Declined'} {doc.by_client ? `by ${doc.response_name}` : forClient ? 'and recorded by the office' : `(recorded by ${doc.response_name})`} on {new Date(doc.responded_at).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}.
          {doc.response_note && ` “${doc.response_note}”`}
        </p>
      )}
      {!forClient && doc.status === 'sent' && !inPortal && (
        <section className="card form no-print">
          <p className="small">{doc.clients?.name} hasn’t joined the client portal yet, so they can’t open this {lower} on their own. Invite them, or print it.</p>
          {can('invite_people') && doc.clients && <PortalInvite client={doc.clients} />}
        </section>
      )}

      <article className="card form paper">
        <div className="row spread nowrap top">
          <span className="person">
            {logo && <img className="brand-logo" src={logo} alt="" />}
            <span><strong>{company}</strong>{phone && <span className="muted small">{phone}</span>}</span>
          </span>
          <DocBadge doc={doc} forClient={forClient} />
        </div>
        <h1>{kind} {doc.number}</h1>
        <dl className="facts">
          <div><dt>For</dt><dd>{!forClient && can('view_clients') ? <Link to={`/clients/${doc.client_id}`}>{doc.clients?.name}</Link> : doc.clients?.name}</dd></div>
          {doc.properties && <div><dt>Property</dt><dd>{[doc.properties.address, doc.properties.city, `${doc.properties.state} ${doc.properties.zip}`.trim()].filter(Boolean).join(', ')}</dd></div>}
          <div><dt>Date</dt><dd>{longDay(doc.issue_date)}</dd></div>
          {doc.due_date && <div><dt>{doc.kind === 'invoice' ? 'Due' : 'Good until'}</dt><dd className={late && owes ? 'down' : ''}>{longDay(doc.due_date)}</dd></div>}
        </dl>
        <ul className="list bill-items">
          {doc.billing_lines.map((l) => (
            <li key={l.id}>
              <span>{l.description}{Number(l.qty) !== 1 && <span className="muted small"> · {Number(l.qty)} × {money(l.unit_price)}</span>}</span>
              <span className="n">{money(l.amount)}</span>
            </li>
          ))}
        </ul>
        <Totals subtotal={doc.subtotal} tax={doc.tax} taxRate={Number(doc.tax_rate)} total={doc.total} paid={Number(doc.amount_paid)} />
        {doc.notes && <p className="msg-body">{doc.notes}</p>}
      </article>

      {doc.billing_payments.length > 0 && (
        <section className="card no-print">
          <h2>Payments</h2>
          <ul className="list">
            {doc.billing_payments.map((p) => (
              <li key={p.id}>
                <span>{formatDay(p.paid_on)}<span className="muted small"> · {paidLine(p)}</span></span>
                {manages && <button className="link danger" onClick={() => setStep({ remove: p })} aria-label={`Remove payment of ${money(p.amount)}`}>Remove</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {error && <p className="error no-print" role="alert">{error}</p>}
      <div className="row no-print">
        {manages && doc.status === 'draft' && <button className="accent" onClick={() => void run('send_billing_doc', { did: doc.id }).then(setError)}><Icon name="send" size={18} /> Send to client</button>}
        {answerable && (
          <>
            <button className="accent" onClick={() => setStep('approve')}><Icon name="check" size={18} /> {forClient ? 'Approve quote' : 'Client said yes'}</button>
            <button className="secondary" onClick={() => setStep('decline')}>{forClient ? 'Decline' : 'Client said no'}</button>
          </>
        )}
        {manages && owes && <button className="accent" onClick={() => setStep('pay')}>Record payment</button>}
        {doc.status === 'approved' && visits.length === 0 && doc.property_id && can('manage_schedule') && <button className="accent" onClick={() => setStep('book')}><Icon name="calendar" size={18} /> Book the work</button>}
        {manages && doc.status === 'approved' && invoices.length === 0 && <Link className="pill" to={newDocLink('invoice', { quote: doc.id })}>Make invoice</Link>}
        {invoices.map((i) => <Link key={i.id} className="pill" to={`/billing/${i.id}`}>Invoice {i.number}</Link>)}
        {manages && doc.quote_id && <Link className="pill" to={`/billing/${doc.quote_id}`}>See the quote</Link>}
        {manages && doc.status === 'sent' && inPortal && doc.clients?.phone && <a className="pill" href={smsHref(doc.clients.phone, text)}><Icon name="message" size={16} /> Text the link</a>}
        {editable && <Link className="pill" to={`/billing/${doc.id}/edit`}>Edit</Link>}
        <button className="secondary" onClick={() => window.print()}>Print or save PDF</button>
        {manages && doc.status === 'draft' && <button className="link danger push" onClick={() => setStep('delete')}>Delete draft</button>}
        {manages && !['draft', 'void'].includes(doc.status) && Number(doc.amount_paid) === 0 && <button className="link danger push" onClick={() => setStep('cancel')}>Cancel {lower}</button>}
      </div>
      {visits.length > 0 && <p className="muted small no-print">Booked for {visits.map((v) => formatDay(v.scheduled_date)).join(' and ')}.</p>}
      {forClient && owes && !doc.notes && <p className="muted small no-print">Ask the office how to pay{phone && `: ${phone}`}.</p>}

      {(step === 'approve' || step === 'decline') && (
        <Confirm
          title={step === 'approve' ? `Approve ${money(doc.total)}?` : 'Decline this quote?'}
          body={forClient
            ? step === 'approve' ? `This tells ${company} to go ahead with the work.` : `${company} will see that you said no.`
            : `This records ${doc.clients?.name}’s answer under your name.`}
          note={forClient ? 'Add a note (optional)' : 'What they said (optional)'}
          action={step === 'approve' ? 'Approve' : 'Decline'}
          onClose={close}
          onConfirm={(note) => run('respond_to_quote', { did: doc.id, expected_version: doc.version, approve: step === 'approve', note })}
        />
      )}
      {step === 'cancel' && (
        <Confirm danger title={`Cancel ${lower} ${doc.number}?`} action={`Cancel ${lower}`} onClose={close}
          body={`It stays in your records marked Canceled, and the client sees that too.${doc.kind === 'invoice' ? ' Its visits can go on another invoice.' : ''} This can’t be undone.`}
          onConfirm={() => run('cancel_billing_doc', { did: doc.id })} />
      )}
      {step === 'delete' && (
        <Confirm danger title="Delete this draft?" body="The client never saw it. This can’t be undone." action="Delete draft" onClose={close}
          onConfirm={async () => {
            const { error } = await supabase.rpc('delete_billing_draft', { did: doc.id })
            if (error) return error.message
            navigate('/billing', { replace: true })
            return null
          }} />
      )}
      {step !== null && typeof step === 'object' && (
        <Confirm danger title={`Remove this payment of ${money(step.remove.amount)}?`} body="Use this for a mistake or a check that bounced. The invoice goes back to unpaid." action="Remove payment" onClose={close}
          onConfirm={() => run('remove_payment', { pid: step.remove.id })} />
      )}
      {step === 'pay' && <PaymentSheet due={balance(doc)} onClose={close} onSave={(p) => run('record_payment', { did: doc.id, ...p })} />}
      {step === 'book' && <BookWork doc={doc} onClose={(changed) => { close(); if (changed) void load() }} />}
    </div>
  )
}

interface ConfirmProps { title: string; body: string; action: string; note?: string; danger?: boolean; onClose: () => void; onConfirm: (note: string) => Promise<string | null> }

function Confirm({ title, body, action, note, danger, onClose, onConfirm }: ConfirmProps) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const failed = await onConfirm(value)
    if (failed) {
      setError(failed)
      setBusy(false)
    }
  }
  return (
    <Sheet onClose={onClose}>
      <form className="card form dialog" role="dialog" aria-label={title} onSubmit={submit}>
        <h2>{title}</h2>
        <p className="muted">{body}</p>
        {note && <label>{note}<textarea rows={2} maxLength={1000} value={value} onChange={(e) => setValue(e.target.value)} /></label>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          <button className={danger ? 'danger' : 'accent'} disabled={busy}>{action}</button>
          <button type="button" className="secondary" onClick={onClose}>Go back</button>
        </div>
      </form>
    </Sheet>
  )
}

function PaymentSheet({ due, onClose, onSave }: { due: number; onClose: () => void; onSave: (p: { amount: number; method: PaymentMethod; paid_on: string; reference: string }) => Promise<string | null> }) {
  const [form, setForm] = useState({ amount: due.toFixed(2), method: 'check' as PaymentMethod, paid_on: today(), reference: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const failed = await onSave({ ...form, amount: Number(form.amount) })
    if (failed) {
      setError(failed)
      setBusy(false)
    }
  }
  return (
    <Sheet onClose={onClose}>
      <form className="card form dialog" role="dialog" aria-label="Record payment" onSubmit={submit}>
        <h2>Record payment</h2>
        <p className="muted">{money(due)} is still due.</p>
        <div className="grid2">
          <label>Amount ($)<input type="number" required min="0.01" max={due.toFixed(2)} step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')} /></label>
          <label>How they paid
            <select value={form.method} onChange={set('method')}>
              {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
            </select>
          </label>
          <label>Date<input type="date" required value={form.paid_on} onChange={set('paid_on')} /></label>
          <label>{form.method === 'check' ? 'Check number' : 'Reference'} (optional)<input maxLength={100} value={form.reference} onChange={set('reference')} /></label>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          <button className="accent" disabled={busy}>Save payment</button>
          <button type="button" className="secondary" onClick={onClose}>Go back</button>
        </div>
      </form>
    </Sheet>
  )
}

/** Opens the usual job form as one visit covering the whole quote. */
function BookWork({ doc, onClose }: { doc: FullDoc; onClose: (changed: boolean) => void }) {
  const { services, members, teams } = useCompanyLookups()
  if (!services.length) return null
  return (
    <JobDialog
      defaults={{
        property_id: doc.property_id!, scheduled_date: today(), service_id: doc.billing_lines.find((l) => l.service_id)?.service_id ?? undefined,
        price: Number(doc.subtotal), notes: doc.billing_lines.filter((l) => Number(l.amount) >= 0).map((l) => l.description).join('; '), quote_id: doc.id,
      }}
      services={services} members={members} teams={teams} onClose={onClose}
    />
  )
}
