import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DocItem } from '../components/BillingSummary'
import Icon from '../components/Icon'
import { DOC_SELECT, UNBILLED_DAYS, balance, isLate, isOwed, loadUnbilled, newDocLink, type BillingRow, type DocKind, type UnbilledVisit } from '../lib/billing'
import { useCompany } from '../lib/company'
import { money } from '../lib/dates'
import { supabase } from '../lib/supabase'

function useDocs(companyId: string) {
  const [docs, setDocs] = useState<BillingRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void supabase.from('billing_docs').select(DOC_SELECT).eq('company_id', companyId)
      .order('created_at', { ascending: false }).limit(500)
      .then(({ data, error }) => {
        setDocs((data as BillingRow[]) ?? [])
        setError(error?.message ?? null)
      })
  }, [companyId])
  return { docs, error }
}

export default function Billing() {
  return useCompany().role === 'client' ? <PortalBilling /> : <OfficeBilling />
}

const FILTERS: Record<DocKind, { id: string; name: string; test: (d: BillingRow) => boolean }[]> = {
  invoice: [
    { id: 'open', name: 'Unpaid', test: isOwed },
    { id: 'late', name: 'Overdue', test: isLate },
    { id: 'draft', name: 'Drafts', test: (d) => d.status === 'draft' },
    { id: 'paid', name: 'Paid', test: (d) => d.status === 'paid' },
    { id: 'all', name: 'All', test: () => true },
  ],
  quote: [
    { id: 'open', name: 'Waiting', test: (d) => d.status === 'sent' && !isLate(d) },
    { id: 'approved', name: 'Approved', test: (d) => d.status === 'approved' },
    { id: 'draft', name: 'Drafts', test: (d) => d.status === 'draft' },
    { id: 'all', name: 'All', test: () => true },
  ],
}

function OfficeBilling() {
  const { companyId, can, menuLabel } = useCompany()
  const { docs, error } = useDocs(companyId)
  const [params, setParams] = useSearchParams()
  const [unbilled, setUnbilled] = useState<UnbilledVisit[]>([])
  const canEdit = can('manage_billing')
  const kind: DocKind = params.get('tab') === 'quotes' ? 'quote' : 'invoice'
  const filters = FILTERS[kind]
  const filter = filters.find((f) => f.id === params.get('show')) ?? filters[0]
  const show = (next: { tab?: string; show?: string }) => setParams(next as Record<string, string>, { replace: true })

  useEffect(() => {
    if (canEdit) void loadUnbilled(companyId).then(setUnbilled)
  }, [companyId, canEdit])

  const toBill = useMemo(() => {
    const by = new Map<string, { name: string; visits: number; total: number }>()
    for (const v of unbilled) {
      const id = v.properties!.client_id
      const c = by.get(id) ?? { name: v.properties!.clients?.name ?? '', visits: 0, total: 0 }
      by.set(id, { ...c, visits: c.visits + 1, total: c.total + Number(v.price) })
    }
    return [...by].sort((a, b) => b[1].total - a[1].total)
  }, [unbilled])

  const invoiced = new Set((docs ?? []).filter((d) => d.quote_id && d.status !== 'void').map((d) => d.quote_id))
  const quotesToBill = canEdit ? (docs ?? []).filter((d) => d.status === 'approved' && !invoiced.has(d.id)) : []

  const mine = (docs ?? []).filter((d) => d.kind === kind)
  const owed = (docs ?? []).filter(isOwed)
  const sum = (rows: BillingRow[]) => rows.reduce((s, d) => s + balance(d), 0)
  const listed = mine.filter(filter.test)
  const tabName = kind === 'quote' ? 'quotes' : 'invoices'

  return (
    <div className="page">
      <div className="page-head">
        <h1>{menuLabel('billing')}</h1>
        {canEdit && (
          <div className="row">
            <Link className="pill" to={newDocLink('quote')}><Icon name="plus" size={16} /> Quote</Link>
            <Link className="pill" to={newDocLink('invoice')}><Icon name="plus" size={16} /> Invoice</Link>
          </div>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="stats">
        <div className="card stat"><span className="label">Unpaid</span><span className="big">{money(sum(owed))}</span></div>
        <div className="card stat"><span className="label">Overdue</span><span className={`big ${owed.some(isLate) ? 'down' : ''}`}>{money(sum(owed.filter(isLate)))}</span></div>
      </div>

      <div className="tabs">
        <button className={kind === 'invoice' ? 'active' : ''} aria-pressed={kind === 'invoice'} onClick={() => show({})}>Invoices</button>
        <button className={kind === 'quote' ? 'active' : ''} aria-pressed={kind === 'quote'} onClick={() => show({ tab: 'quotes' })}>Quotes</button>
      </div>
      <div className="line-tabs" role="group" aria-label={`Filter ${tabName}`}>
        {filters.map((f) => (
          <button key={f.id} aria-pressed={f === filter} onClick={() => show({ ...(kind === 'quote' && { tab: 'quotes' }), show: f.id })}>
            {f.name} <span>{mine.filter(f.test).length}</span>
          </button>
        ))}
      </div>
      {docs === null ? <p className="muted">Loading…</p>
        : listed.length === 0 ? <p className="muted">{mine.length === 0 ? `No ${tabName} yet.` : `No ${tabName} here.`}</p>
          : <ul className="rows">{listed.map((d) => <li key={d.id}><DocItem doc={d} title={d.clients?.name} /></li>)}</ul>}

      {kind === 'invoice' && toBill.length + quotesToBill.length > 0 && (
        <section className="settings-group">
          <div className="section-head"><h2>Not invoiced yet</h2></div>
          <ul className="rows">
            {quotesToBill.map((d) => (
              <li key={d.id} className="item">
                <span className="main"><strong>{d.clients?.name}</strong><span className="muted small">Approved quote {d.number}, {money(d.total)}</span></span>
                <Link className="pill" to={newDocLink('invoice', { quote: d.id })} aria-label={`Invoice quote ${d.number}`}>Invoice</Link>
              </li>
            ))}
            {toBill.map(([id, c]) => (
              <li key={id} className="item">
                <span className="main"><strong>{c.name}</strong><span className="muted small">{c.visits} {c.visits === 1 ? 'visit' : 'visits'}, {money(c.total)}</span></span>
                <Link className="pill" to={newDocLink('invoice', { client: id, visits: 'all' })} aria-label={`Invoice ${c.name}`}>Invoice</Link>
              </li>
            ))}
          </ul>
          <p className="muted small">Approved quotes, and finished visits from the last {UNBILLED_DAYS} days.</p>
        </section>
      )}
    </div>
  )
}

function PortalBilling() {
  const { companyId, name } = useCompany()
  const { docs, error } = useDocs(companyId)
  const owed = (docs ?? []).filter(isOwed)
  const groups = [
    { name: 'Invoices', rows: (docs ?? []).filter((d) => d.kind === 'invoice') },
    { name: 'Quotes', rows: (docs ?? []).filter((d) => d.kind === 'quote') },
  ].filter((g) => g.rows.length)
  return (
    <div className="page">
      <div className="page-head"><div><p className="eyebrow">{name}</p><h1>Billing</h1></div></div>
      {error && <p className="error" role="alert">{error}</p>}
      {docs === null ? <p className="muted">Loading…</p> : (
        <section className="hero">
          <div><span className="label">You owe</span><span className="figure">{money(owed.reduce((s, d) => s + balance(d), 0))}</span></div>
        </section>
      )}
      {docs?.length === 0 && <p className="muted">Your quotes and invoices will show up here.</p>}
      {groups.map((g) => (
        <section key={g.name} className="settings-group">
          <h2>{g.name}</h2>
          <ul className="rows">{g.rows.map((d) => <li key={d.id}><DocItem doc={d} forClient /></li>)}</ul>
        </section>
      ))}
    </div>
  )
}
