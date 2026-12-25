import { addDays, money, today } from './dates'
import { supabase } from './supabase'
import type { JobRow } from './types'

export type DocKind = 'quote' | 'invoice'
export type DocStatus = 'draft' | 'sent' | 'approved' | 'declined' | 'paid' | 'void'
export type PaymentMethod = 'cash' | 'check' | 'card' | 'transfer' | 'other'

export interface BillingDoc {
  id: string
  company_id: string
  kind: DocKind
  number: number
  client_id: string
  property_id: string | null
  quote_id: string | null
  status: DocStatus
  issue_date: string
  due_date: string | null
  notes: string
  tax_rate: number
  subtotal: number
  tax: number
  total: number
  amount_paid: number
  version: number
  sent_at: string | null
  responded_at: string | null
  response_name: string | null
  response_note: string | null
  by_client: boolean | null
}
export type BillingRow = BillingDoc & { clients: { name: string } | null }

export interface BillingLine {
  id: string
  description: string
  qty: number
  unit_price: number
  amount: number
  service_id: string | null
  job_id: string | null
}

export interface Payment {
  id: string
  amount: number
  method: PaymentMethod
  paid_on: string
  reference: string
}

export const DOC_SELECT = '*, clients(name)'

export const KIND_NAME: Record<DocKind, string> = { quote: 'Quote', invoice: 'Invoice' }
export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Cash', check: 'Check', card: 'Card', transfer: 'Bank transfer or app', other: 'Other',
}

export const balance = (d: Pick<BillingDoc, 'total' | 'amount_paid'>) => Number(d.total) - Number(d.amount_paid)
export const isOwed = (d: BillingDoc) => d.kind === 'invoice' && d.status === 'sent'
/** Past its date and still open: an overdue invoice or an expired quote. */
export const isLate = (d: BillingDoc) => d.status === 'sent' && d.due_date !== null && d.due_date < today()

export type Tone = 'good' | 'warn' | 'bad' | 'plain'

/** One word for where a document stands, the same everywhere it is listed. */
export function docState(d: BillingDoc, forClient = false): { label: string; tone: Tone } {
  switch (d.status) {
    case 'draft': return { label: 'Draft', tone: 'plain' }
    case 'void': return { label: 'Canceled', tone: 'plain' }
    case 'approved': return { label: 'Approved', tone: 'good' }
    case 'declined': return { label: 'Declined', tone: 'bad' }
    case 'paid': return { label: 'Paid', tone: 'good' }
    case 'sent':
      if (d.kind === 'quote') return isLate(d) ? { label: 'Expired', tone: 'plain' } : { label: forClient ? 'Needs your answer' : 'Waiting', tone: 'warn' }
      if (isLate(d)) return { label: 'Overdue', tone: 'bad' }
      return Number(d.amount_paid) > 0 ? { label: 'Partly paid', tone: 'warn' } : { label: forClient ? 'To pay' : 'Unpaid', tone: 'warn' }
  }
}

export function newDocLink(kind: DocKind, from: { client?: string | null; property?: string | null; service?: string | null; quote?: string; visits?: 'all' } = {}) {
  const q = new URLSearchParams({ kind })
  for (const [k, v] of Object.entries(from)) if (v) q.set(k, v)
  return `/billing/new?${q}`
}

/** Same rounding as the database, which works out the saved totals itself. */
const cents = (n: number) => Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-6) / 100
export function totals(lines: { qty: string; unit_price: string }[], taxRate: number) {
  const amounts = lines.map((l) => cents((Number(l.qty) || 0) * (Number(l.unit_price) || 0)))
  const subtotal = cents(amounts.reduce((a, b) => a + b, 0))
  const tax = cents((subtotal * taxRate) / 100)
  return { amounts, subtotal, tax, total: cents(subtotal + tax) }
}

export type UnbilledVisit = Pick<JobRow, 'id' | 'scheduled_date' | 'price' | 'service_id' | 'services'> & {
  properties: { address: string; client_id: string; clients: { name: string } | null } | null
}

/** How far back finished visits are offered for billing. */
export const UNBILLED_DAYS = 90

/**
 * Finished visits that aren't on any invoice yet, for the whole company or one client.
 * Visits booked from a quote are left out: the quote itself gets invoiced.
 */
export async function loadUnbilled(companyId: string, clientId?: string): Promise<UnbilledVisit[]> {
  let q = supabase.from('jobs')
    .select('id, scheduled_date, price, service_id, services(name), properties!inner(address, client_id, clients(name)), billing_lines(id), quote:billing_docs!jobs_quote_fk(status)')
    .eq('company_id', companyId).eq('status', 'done').gt('price', 0).gte('scheduled_date', addDays(today(), -UNBILLED_DAYS))
    .is('billing_lines', null)
  if (clientId) q = q.eq('properties.client_id', clientId)
  const { data } = await q.order('scheduled_date').limit(1000)
  const rows = (data as unknown as (UnbilledVisit & { quote: { status: DocStatus } | null })[]) ?? []
  return rows.filter((v) => !v.quote || v.quote.status === 'void')
}

export const paidLine = (p: Payment) => `${METHOD_LABEL[p.method]}${p.reference ? ` ${p.reference}` : ''}, ${money(p.amount)}`
