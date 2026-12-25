import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { balance, isOwed, newDocLink, type BillingDoc } from '../lib/billing'
import { useCompany } from '../lib/company'
import { money } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { DocItem } from './BillingSummary'

/** One client's quotes and invoices, on their page. */
export default function ClientBilling({ clientId }: { clientId: string }) {
  const { can } = useCompany()
  const [docs, setDocs] = useState<BillingDoc[]>([])

  useEffect(() => {
    void supabase.from('billing_docs').select('*').eq('client_id', clientId).order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => setDocs((data as BillingDoc[]) ?? []))
  }, [clientId])

  const owes = docs.filter(isOwed).reduce((s, d) => s + balance(d), 0)
  return (
    <section className="settings-group">
      <div className="section-head"><h2>Quotes and invoices</h2>{owes > 0 && <span className="small">Owes {money(owes)}</span>}</div>
      {docs.length === 0 ? <p className="muted small">None yet.</p> : (
        <ul className="rows">{docs.map((d) => <li key={d.id}><DocItem doc={d} /></li>)}</ul>
      )}
      {can('manage_billing') && (
        <div className="row">
          <Link className="pill" to={newDocLink('quote', { client: clientId })}>New quote</Link>
          <Link className="pill" to={newDocLink('invoice', { client: clientId })}>New invoice</Link>
        </div>
      )}
    </section>
  )
}
