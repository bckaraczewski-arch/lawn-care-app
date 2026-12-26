// Creates the "Demo Lawn Co" company used while login is skipped (VITE_DEMO_MODE=true):
// one account per role plus sample clients, plans, visits, messages and requests.
// Safe to run again: existing accounts are reused and data is only added to an empty company.
// Needs Confirm email off in Supabase. Usage: node --env-file=.env.local scripts/seed-demo.mjs
import { createClient } from '@supabase/supabase-js'
import demo from '../src/lib/demo-accounts.json' with { type: 'json' }

const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_ANON_KEY
const iso = (d) => d.toISOString().slice(0, 10)
const day = (n) => iso(new Date(Date.now() + n * 864e5))
const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.message}`)
  return data
}

async function login(account) {
  const sb = createClient(url, key, { auth: { persistSession: false } })
  let { data, error } = await sb.auth.signInWithPassword({ email: account.email, password: demo.password })
  if (error) ({ data, error } = await sb.auth.signUp({ email: account.email, password: demo.password }))
  if (error || !data.session) throw new Error(`${account.role}: ${error?.message ?? 'no session (is Confirm email off?)'}`)
  return { sb, id: data.user.id, ...account }
}

const users = {}
for (const a of demo.accounts) users[a.role] = await login(a)
const O = users.owner

// Company -------------------------------------------------------------------
const mine = must(await O.sb.from('memberships').select('company_id, companies(name)').eq('user_id', O.id), 'memberships')
let cid = mine.find((m) => m.companies?.name === demo.company)?.company_id
if (!cid) cid = must(await O.sb.rpc('create_company', { company_name: demo.company, owner_name: O.name }), 'create company')
console.log(`Company ${demo.company}: ${cid}`)

const existing = must(await O.sb.from('clients').select('id').eq('company_id', cid), 'clients')
if (existing.length) {
  console.log('Already has data; checking members only.')
}

// Clients and properties ----------------------------------------------------
const svc = must(await O.sb.from('services').select('id, name, default_price').eq('company_id', cid), 'services')
const byName = Object.fromEntries(svc.map((s) => [s.name, s]))
const mow = byName.Mowing ?? svc[0]
const people = [
  ['Pat Green', '555-0101', '12 Oak St', 'weekly', 45, 'Dog in back yard, close the gate'],
  ['Maria Lopez', '555-0102', '48 Maple Ave', 'weekly', 55, ''],
  ['James Carter', '555-0103', '7 Birch Ln', 'biweekly', 60, 'Gate code 2468'],
  ['Hannah Kim', '555-0104', '301 Cedar Ct', 'weekly', 40, ''],
  ['Northside Church', '555-0105', '900 Elm Rd', 'weekly', 120, 'Mow before Saturday events'],
  ['Devon Brooks', '555-0106', '22 Willow Way', 'every4weeks', 50, ''],
]
let pat
if (!existing.length) {
  for (const [i, [name, phone, address, frequency, price, notes]] of people.entries()) {
    const c = must(await O.sb.from('clients').insert({ company_id: cid, name, phone, notes }).select('id').single(), `client ${name}`)
    const p = must(await O.sb.from('properties').insert({ company_id: cid, client_id: c.id, address, city: 'Springfield', state: 'IL', zip: '62704' }).select('id').single(), `property ${name}`)
    if (i === 0) pat = { client: c.id, property: p.id }
    users.__props ??= []
    users.__props.push(p.id)
    must(await O.sb.from('recurring_plans').insert({ company_id: cid, property_id: p.id, service_id: mow.id, frequency, start_date: day(-14 + (i % 5)), price }), `plan ${name}`)
  }
} else {
  const c = must(await O.sb.from('clients').select('id, properties(id)').eq('company_id', cid).eq('name', 'Pat Green').single(), 'Pat')
  pat = { client: c.id, property: c.properties[0]?.id }
}

// Members -------------------------------------------------------------------
const members = must(await O.sb.from('memberships').select('user_id').eq('company_id', cid), 'members')
for (const role of ['secretary', 'receptionist', 'crew', 'client']) {
  const u = users[role]
  if (members.some((m) => m.user_id === u.id)) continue
  const inv = must(await O.sb.from('invites').insert({ company_id: cid, created_by: O.id, role, label: u.name, ...(role === 'client' ? { client_id: pat.client } : {}) }).select('token').single(), `invite ${role}`)
  must(await u.sb.rpc('accept_invite', { invite_token: inv.token, member_name: u.name }), `join ${role}`)
  console.log(`Joined: ${role}`)
}

// Visits, messages, requests (first run only) -------------------------------
if (!existing.length) {
  const C = users.crew
  must(await O.sb.from('recurring_plans').update({ crew_user_id: C.id }).eq('company_id', cid), 'assign crew')
  must(await O.sb.rpc('generate_jobs', { cid, through_date: day(35) }), 'generate jobs')
  // Plans only generate visits from today on, so add two weeks of finished history.
  const past = users.__props.flatMap((prop, i) => [-7, -14].map((n) => ({
    company_id: cid, property_id: prop, service_id: mow.id, crew_user_id: C.id, scheduled_date: day(n + (i % 3)),
    status: 'done', completed_at: `${day(n + (i % 3))}T15:00:00Z`, price: people[i][4], crew_notes: 'All good. Edged and blew off the walks.',
  })))
  must(await O.sb.from('jobs').insert(past), 'history')
  // One-off visits the front desk still has to give a crew.
  const cleanup = byName['Leaf cleanup'] ?? byName['Cleanup'] ?? svc[1] ?? mow
  for (const [n, prop] of [[1, users.__props[2]], [3, users.__props[3]]])
    must(await O.sb.from('jobs').insert({ company_id: cid, property_id: prop, service_id: cleanup.id, scheduled_date: day(n), price: cleanup.default_price, notes: 'One-off visit' }), 'one-off')

  const P = users.client
  must(await P.sb.from('messages').insert({ company_id: cid, client_id: pat.client, kind: 'custom', channel: 'portal', direction: 'in', to_address: 'office', body: 'Hi! Could the crew also trim the hedges out front this week?', status: 'sent', created_by: P.id }), 'client message')
  must(await P.sb.from('service_requests').insert({ company_id: cid, client_id: pat.client, property_id: pat.property, kind: 'new_service', details: 'Leaf cleanup before Thanksgiving, please.', created_by: P.id }), 'request')
  must(await O.sb.from('messages').insert({ company_id: cid, client_id: pat.client, kind: 'custom', channel: 'portal', direction: 'out', to_address: 'portal', body: 'Welcome to your client portal! Message us here anytime.', status: 'sent', created_by: O.id }), 'office message')
  // Demo clients have no real addresses: never send anything queued.
  await O.sb.from('messages').update({ status: 'skipped' }).eq('company_id', cid).eq('status', 'queued')
  console.log(`Seeded ${people.length} clients and ${past.length} completed visits.`)
}

// Spots on the stops map: the demo streets are made up, so no address lookup would find them ---
const spots = {
  '12 Oak St': [39.7836, -89.6742], '48 Maple Ave': [39.7871, -89.6689], '7 Birch Ln': [39.7809, -89.6655],
  '301 Cedar Ct': [39.7768, -89.6707], '900 Elm Rd': [39.7793, -89.6795], '22 Willow Way': [39.7862, -89.6811],
}
for (const [address, [lat, lng]] of Object.entries(spots)) {
  const { error } = await O.sb.from('properties').update({ lat, lng, geo_checked_at: new Date().toISOString() })
    .eq('company_id', cid).eq('address', address).eq('city', 'Springfield').is('lat', null)
  if (error) { console.log(`Map spots skipped (run migration 0011 first): ${error.message}`); break }
}

// Quotes and invoices (added once, also to a demo company made before they existed) ---------
const billed = must(await O.sb.from('billing_docs').select('id').eq('company_id', cid).limit(1), 'billing')
if (!billed.length) {
  const list = must(await O.sb.from('clients').select('id, name, properties(id, address)').eq('company_id', cid), 'clients for billing')
  const who = (name) => list.find((c) => c.name === name)
  const make = async (kind, name, issued, due, lines, send = true, extra = {}) => {
    const c = who(name)
    if (!c) return null
    const doc = { kind, client_id: c.id, property_id: c.properties[0]?.id ?? null, issue_date: day(issued), due_date: day(due), tax_rate: 0,
      notes: kind === 'invoice' ? 'Pay by check to Demo Lawn Co. Thank you!' : 'Includes hauling everything away.', ...extra }
    const id = must(await O.sb.rpc('save_billing_doc', { cid, did: null, expected_version: null, doc, lines }), `${kind} for ${name}`)
    if (send) must(await O.sb.rpc('send_billing_doc', { did: id }), `send to ${name}`)
    return id
  }
  // Up to `n` finished visits of one client, each on its own line.
  const visits = async (name, n) => {
    const props = who(name)?.properties.map((p) => p.id) ?? []
    const jobs = must(await O.sb.from('jobs').select('id, scheduled_date, price, services(name)').in('property_id', props).eq('status', 'done').gt('price', 0).order('scheduled_date').limit(n), 'visits')
    return jobs.map((j) => ({ description: `${j.services.name}, ${j.scheduled_date}`, qty: 1, unit_price: j.price, job_id: j.id }))
  }
  const cleanup = (qty) => [{ description: 'Leaf cleanup', qty, unit_price: 120, service_id: byName['Leaf cleanup']?.id ?? null }]
  await make('quote', 'Pat Green', -1, 29, [...cleanup(1), { description: 'Trim the front hedges', qty: 1, unit_price: 75 }])
  const yes = await make('quote', 'Northside Church', -4, 26, cleanup(3))
  if (yes) must(await O.sb.rpc('respond_to_quote', { did: yes, expected_version: 1, approve: true, note: 'Said yes on the phone.' }), 'approve')
  for (const [name, issued, due, pay] of [['Pat Green', -2, 12, 0], ['James Carter', -30, -16, 0], ['Hannah Kim', -6, 8, 1]]) {
    const lines = await visits(name, 2)
    if (!lines.length) continue
    const id = await make('invoice', name, issued, due, lines)
    const total = lines.reduce((s, l) => s + Number(l.unit_price), 0)
    if (pay) must(await O.sb.rpc('record_payment', { did: id, amount: total * pay, method: 'check', paid_on: day(-1), reference: '1042' }), 'payment')
  }
  await make('invoice', 'Maria Lopez', 0, 14, [{ description: 'Replace two sprinkler heads', qty: 2, unit_price: 18.5 }], false)
  console.log('Added sample quotes and invoices.')
}
console.log('Demo ready.')
