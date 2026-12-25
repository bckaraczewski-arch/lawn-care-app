import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { DOC_SELECT, KIND_NAME, balance, docState, isLate, isOwed, type BillingDoc, type BillingRow } from '../lib/billing'
import { useCompany } from '../lib/company'
import { formatDay, money } from '../lib/dates'
import { supabase } from '../lib/supabase'
import Icon from './Icon'

export function DocBadge({ doc, forClient }: { doc: BillingDoc; forClient?: boolean }) {
  const { label, tone } = docState(doc, forClient)
  return <span className={`badge tone-${tone}`}>{label}</span>
}

/** A tappable row for one quote or invoice. Staff see whose it is; clients see what it is. */
export function DocItem({ doc, title, forClient }: { doc: BillingDoc; title?: string; forClient?: boolean }) {
  const name = `${KIND_NAME[doc.kind]} ${doc.number}`
  const open = doc.status === 'sent' && doc.due_date
  const word = !open ? 'Made' : doc.kind === 'quote' ? (isLate(doc) ? 'Expired' : 'Good until') : isLate(doc) ? 'Was due' : 'Due'
  const day = formatDay(open || doc.issue_date, { month: 'short', day: 'numeric' })
  return (
    <Link className="item" to={`/billing/${doc.id}`}>
      <span className="main">
        <strong>{title ?? name}</strong>
        <span className="muted small">{title ? `${name}, ${word.toLowerCase()} ${day}` : `${word} ${day}`}</span>
      </span>
      <span className="side">{money(isOwed(doc) ? balance(doc) : doc.total)}<DocBadge doc={doc} forClient={forClient} /></span>
    </Link>
  )
}

/** Home screen: what clients owe right now. */
export default function BillingSummary() {
  const { companyId, menuLabel } = useCompany()
  const [docs, setDocs] = useState<BillingRow[] | null>(null)

  useEffect(() => {
    void supabase.from('billing_docs').select(DOC_SELECT).eq('company_id', companyId).eq('status', 'sent')
      .then(({ data }) => setDocs((data as BillingRow[]) ?? []))
  }, [companyId])

  if (!docs?.length) return null
  const owed = docs.filter(isOwed)
  const late = owed.filter(isLate)
  const quotes = docs.filter((d) => d.kind === 'quote' && !isLate(d))
  const sum = (rows: BillingRow[]) => rows.reduce((s, d) => s + balance(d), 0)
  return (
    <>
      <div className="section-head"><h2>Money owed to you</h2><Link to="/billing">{menuLabel('billing')} <Icon name="chevronRight" size={16} /></Link></div>
      <div className="stats">
        <div className="card stat">
          <span className="label">Unpaid</span><span className="big">{money(sum(owed))}</span>
          <span className={`small ${late.length ? 'down' : 'muted'}`}>{late.length ? `${money(sum(late))} overdue` : 'Nothing overdue'}</span>
        </div>
        <div className="card stat">
          <span className="label">Quotes waiting</span><span className="big">{quotes.length}</span>
          <span className="small muted">{quotes.length ? `Worth ${money(quotes.reduce((s, d) => s + Number(d.total), 0))}` : 'None out right now'}</span>
        </div>
      </div>
    </>
  )
}

/** Client home: only quotes to answer and invoices to pay, so it disappears when there's nothing to do. */
export function PortalBillingDue() {
  const { companyId } = useCompany()
  const [docs, setDocs] = useState<BillingDoc[]>([])

  useEffect(() => {
    void supabase.from('billing_docs').select('*').eq('company_id', companyId).eq('status', 'sent').order('due_date')
      .then(({ data }) => setDocs(((data as BillingDoc[]) ?? []).filter((d) => d.kind === 'invoice' || !isLate(d))))
  }, [companyId])

  if (!docs.length) return null
  return (
    <>
      <div className="section-head"><h2>Waiting on you</h2><Link to="/billing">All billing <Icon name="chevronRight" size={16} /></Link></div>
      <ul className="rows">{docs.map((d) => <li key={d.id}><DocItem doc={d} forClient /></li>)}</ul>
    </>
  )
}
