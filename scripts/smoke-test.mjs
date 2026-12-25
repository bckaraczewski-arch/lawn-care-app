// End-to-end check against a real Supabase project (email confirmation must be off).
// Creates two test companies and a crew member, then checks isolation and the job flow.
// Usage: node --env-file=.env.local scripts/smoke-test.mjs
import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_ANON_KEY
const run = Date.now().toString(36)
const results = []
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`) }
const client = () => createClient(url, key, { auth: { persistSession: false } })
const iso = (d) => d.toISOString().slice(0, 10)

async function signUp(name) {
  const sb = client()
  const { data, error } = await sb.auth.signUp({ email: `smoke-${name}-${run}@example.com`, password: `Test-${run}-pass!` })
  if (error || !data.session) throw new Error(`signup ${name}: ${error?.message ?? 'no session (is Confirm email off?)'}`)
  return { sb, id: data.user.id }
}

const A = await signUp('owner-a')
const B = await signUp('owner-b')
const C = await signUp('crew-c')

const { data: acme, error: e1 } = await A.sb.rpc('create_company', { company_name: `Smoke Acme ${run}`, owner_name: 'Alice' })
check('owner A creates company', !e1, e1?.message)
const { data: bobco, error: e2 } = await B.sb.rpc('create_company', { company_name: `Smoke Bob ${run}`, owner_name: 'Bob' })
check('owner B creates company', !e2, e2?.message)

const { data: svc } = await A.sb.from('services').select('id, name').eq('company_id', acme)
check('default services seeded', svc?.length === 5, `${svc?.length}`)
const mow = svc?.find((s) => s.name === 'Mowing')

const { data: cl, error: e3 } = await A.sb.from('clients').insert({ company_id: acme, name: 'Pat Green', phone: '555-0100' }).select().single()
check('owner adds client', !e3, e3?.message)
const { data: pr, error: e4 } = await A.sb.from('properties').insert({ company_id: acme, client_id: cl?.id, address: '12 Oak St', gate_code: '1234' }).select().single()
check('owner adds property', !e4, e4?.message)

const { data: inv, error: e5 } = await A.sb.from('invites').insert({ company_id: acme, created_by: A.id, label: 'Carl' }).select().single()
check('owner creates invite', !e5, e5?.message)
const { data: peek } = await client().rpc('peek_invite', { invite_token: inv?.token })
check('invite preview works signed out', peek?.[0]?.company_name?.startsWith('Smoke Acme'))
const { error: e6 } = await C.sb.rpc('accept_invite', { invite_token: inv?.token, member_name: 'Carl' })
check('crew accepts invite', !e6, e6?.message)

const today = iso(new Date())
const { error: e7 } = await A.sb.from('recurring_plans').insert({ company_id: acme, property_id: pr?.id, service_id: mow?.id, crew_user_id: C.id, frequency: 'weekly', start_date: today, price: 45 })
check('owner adds weekly plan', !e7, e7?.message)
const through = iso(new Date(Date.now() + 55 * 864e5))
const { data: made, error: e8 } = await A.sb.rpc('generate_jobs', { cid: acme, through_date: through })
check('8 weekly jobs generated', made === 8, e8?.message ?? `${made}`)

const { data: bSees } = await B.sb.from('clients').select('id').eq('company_id', acme)
check('company B cannot see A clients', bSees?.length === 0)
const { data: bJobs } = await B.sb.from('jobs').select('id').eq('company_id', acme)
check('company B cannot see A jobs', bJobs?.length === 0)
const { error: e9 } = await B.sb.from('clients').insert({ company_id: acme, name: 'intruder' })
check('company B cannot add to A', !!e9)

const { data: cJobs } = await C.sb.from('jobs').select('id, price, scheduled_date').order('scheduled_date')
check('crew sees own jobs', cJobs?.length === 8, `${cJobs?.length}`)
const job = cJobs?.[0]
const { error: e10 } = await C.sb.from('jobs').update({ status: 'done', crew_notes: 'smoke test', completed_at: new Date().toISOString() }).eq('id', job?.id)
check('crew marks job done', !e10, e10?.message)
const { error: e11 } = await C.sb.from('jobs').update({ price: 1 }).eq('id', job?.id)
check('crew blocked from changing price', !!e11)

const path = `${acme}/${job?.id}/smoke-${run}.jpg`
const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })
const { error: e12 } = await C.sb.storage.from('job-photos').upload(path, jpeg, { contentType: 'image/jpeg' })
check('crew uploads photo', !e12, e12?.message)
const { error: e13 } = await C.sb.from('job_photos').insert({ company_id: acme, job_id: job?.id, path, kind: 'after' })
check('crew records photo', !e13, e13?.message)
const { data: signed, error: e14 } = await A.sb.storage.from('job-photos').createSignedUrl(path, 60)
check('owner can view photo', !!signed?.signedUrl, e14?.message)
const { data: bSigned } = await B.sb.storage.from('job-photos').createSignedUrl(path, 60)
check('company B cannot view photo', !bSigned?.signedUrl)

// Client messages
const { data: tpl } = await A.sb.from('message_templates').select('kind, channel').eq('company_id', acme)
check('message templates seeded', tpl?.length === 5, `${tpl?.length}`)
await A.sb.from('clients').update({ email: `smoke-client-${run}@example.com` }).eq('id', cl?.id)
const job2 = cJobs?.[1]
await C.sb.from('jobs').update({ status: 'done', completed_at: new Date().toISOString() }).eq('id', job2?.id)
const { data: queued } = await A.sb.from('messages').select('kind, channel, status, subject').eq('job_id', job2?.id)
check('job-complete email queued', queued?.some((m) => m.kind === 'completed' && m.channel === 'email' && m.status === 'queued'), JSON.stringify(queued))
const { error: e15 } = await C.sb.from('messages').insert({ company_id: acme, client_id: cl?.id, job_id: job2?.id, kind: 'on_the_way', channel: 'sms', to_address: '555-0100', body: 'On the way', status: 'sent_from_phone' })
check('crew logs a text from phone', !e15, e15?.message)
const { error: e16 } = await C.sb.from('messages').insert({ company_id: acme, client_id: cl?.id, job_id: job2?.id, kind: 'custom', channel: 'email', to_address: 'x@example.com', body: 'spam' })
check('crew cannot queue server emails', !!e16)
const { data: bMsgs } = await B.sb.from('messages').select('id').eq('company_id', acme)
check('company B cannot see A messages', bMsgs?.length === 0)
// Roles
const R = await signUp('receptionist')
const S = await signUp('secretary')
const P = await signUp('client')
const mkInvite = async (role, extra = {}) => (await A.sb.from('invites').insert({ company_id: acme, created_by: A.id, role, ...extra }).select('token').single()).data?.token
const { error: e20 } = await R.sb.rpc('accept_invite', { invite_token: await mkInvite('receptionist'), member_name: 'Rae' })
const { error: e21 } = await S.sb.rpc('accept_invite', { invite_token: await mkInvite('secretary'), member_name: 'Sue' })
const { error: e22 } = await P.sb.rpc('accept_invite', { invite_token: await mkInvite('client', { client_id: cl?.id }), member_name: 'Pat' })
check('receptionist, secretary and client join', !e20 && !e21 && !e22, [e20, e21, e22].filter(Boolean).map((e) => e.message).join('; '))
const { data: rjob, error: e23 } = await R.sb.from('jobs').insert({ company_id: acme, property_id: pr?.id, service_id: mow?.id, scheduled_date: today, price: 1 }).select('id, price').single()
check('receptionist books a job at the standard price', !e23 && Number(rjob?.price) === 45, e23?.message ?? `${rjob?.price}`)
const { error: e24 } = await R.sb.from('jobs').update({ price: 5 }).eq('id', rjob?.id)
check('receptionist blocked from changing price', !!e24)
const { error: e25 } = await R.sb.from('invites').insert({ company_id: acme, created_by: R.id, role: 'crew' })
check('receptionist blocked from inviting', !!e25)
const { error: e26 } = await S.sb.from('invites').insert({ company_id: acme, created_by: S.id, role: 'owner' })
check('secretary blocked from inviting owners', !!e26)
const { error: e27 } = await S.sb.from('jobs').update({ price: 50 }).eq('id', rjob?.id)
check('secretary can change price', !e27, e27?.message)
const { data: pClients } = await P.sb.from('clients').select('id')
check('client sees only themselves', pClients?.length === 1 && pClients[0].id === cl?.id, `${pClients?.length}`)
const { data: pTeam } = await P.sb.from('memberships').select('user_id')
check('client cannot see the team', pTeam?.length === 1, `${pTeam?.length}`)
const { data: pJobs } = await P.sb.from('jobs').select('id')
check('client sees their visits', (pJobs?.length ?? 0) > 0, `${pJobs?.length}`)
const { data: pSigned } = await P.sb.storage.from('job-photos').createSignedUrl(path, 60)
check('client can see photos of their visit', !!pSigned?.signedUrl)
const { error: e28 } = await P.sb.from('messages').insert({ company_id: acme, client_id: cl?.id, kind: 'custom', channel: 'portal', direction: 'in', to_address: 'office', body: 'Can you skip next week?', status: 'sent', created_by: P.id })
check('client sends a portal message', !e28, e28?.message)
const { error: e29 } = await P.sb.from('service_requests').insert({ company_id: acme, client_id: cl?.id, property_id: pr?.id, kind: 'new_service', details: 'Leaf cleanup please', created_by: P.id })
check('client sends a service request', !e29, e29?.message)
const { data: rReq } = await R.sb.from('service_requests').select('id').eq('company_id', acme)
check('receptionist sees the request', rReq?.length === 1, `${rReq?.length}`)
const { data: cReq } = await C.sb.from('service_requests').select('id')
check('crew cannot see requests', cReq?.length === 0)

// Owner customization
const { data: roles } = await A.sb.from('company_roles').select('id, base').eq('company_id', acme)
check('built-in roles seeded', roles?.length === 5, `${roles?.length}`)
const { error: e30 } = await A.sb.rpc('update_company_settings', { cid: acme, patch: { accent: '#3B9EFF' } })
check('owner changes app settings', !e30, e30?.message)
const { error: e31 } = await S.sb.rpc('update_company_settings', { cid: acme, patch: { accent: '#000000' } })
check('secretary blocked from app settings', !!e31)
const { data: team, error: e32 } = await A.sb.from('teams').insert({ company_id: acme, name: 'North' }).select('id').single()
check('owner creates a team', !e32, e32?.message)
await A.sb.from('team_members').insert({ company_id: acme, team_id: team?.id, user_id: C.id })
const { data: tjob } = await A.sb.from('jobs').insert({ company_id: acme, property_id: pr?.id, service_id: mow?.id, scheduled_date: today, team_id: team?.id, price: 45 }).select('id').single()
const { data: cTeam } = await C.sb.from('jobs').select('id').eq('id', tjob?.id)
check('team member sees the team job', cTeam?.length === 1)
const { error: e33 } = await C.sb.from('memberships').update({ role: 'owner' }).eq('user_id', C.id)
check('crew blocked from promoting themselves', !!e33)
await A.sb.from('company_roles').update({ permissions: { change_prices: false } }).eq('company_id', acme).eq('base', 'secretary').eq('builtin', true)
const { error: e34 } = await S.sb.from('jobs').update({ price: 1 }).eq('id', rjob?.id)
check('turning off a permission takes effect', !!e34)

// Quotes and invoices
const quoteDoc = { kind: 'quote', client_id: cl?.id, property_id: pr?.id, issue_date: today, due_date: through, tax_rate: 8.25 }
const { data: qid, error: e40 } = await A.sb.rpc('save_billing_doc', { cid: acme, did: null, expected_version: null, doc: quoteDoc, lines: [{ description: 'Cleanup', qty: 2, unit_price: 100 }] })
check('owner writes a quote', !e40, e40?.message)
const { data: hidden } = await P.sb.from('billing_docs').select('id')
check('client cannot see a draft', hidden?.length === 0)
const { error: e41 } = await A.sb.rpc('send_billing_doc', { did: qid })
const { data: pq } = await P.sb.from('billing_docs').select('id, total, billing_lines(amount)')
check('client sees the sent quote with its total', !e41 && pq?.length === 1 && Number(pq[0].total) === 216.5 && pq[0].billing_lines.length === 1, e41?.message ?? JSON.stringify(pq))
const { data: rq } = await R.sb.from('billing_docs').select('id')
const { data: cq } = await C.sb.from('billing_docs').select('id')
const { data: bq } = await B.sb.from('billing_docs').select('id').eq('company_id', acme)
check('receptionist, crew and company B cannot see it', rq?.length === 0 && cq?.length === 0 && bq?.length === 0)
const { error: e42 } = await A.sb.from('billing_docs').update({ total: 1 }).eq('id', qid)
check('totals cannot be edited directly', !!e42)
const { error: e43 } = await P.sb.rpc('respond_to_quote', { did: qid, expected_version: 1, approve: true, note: '' })
check('client approves the quote', !e43, e43?.message)
const billable = { cid: acme, did: null, expected_version: null, doc: { kind: 'invoice', client_id: cl?.id, quote_id: qid, issue_date: today }, lines: [{ description: 'Mowing', qty: 1, unit_price: 45, job_id: job?.id }] }
const { data: iid, error: e44 } = await S.sb.rpc('save_billing_doc', billable)
check('secretary invoices a finished visit', !e44, e44?.message)
const { error: e45 } = await S.sb.rpc('save_billing_doc', billable)
check('the same visit cannot be billed twice', !!e45)
const { data: open, error: e46 } = await A.sb.from('jobs').select('id, billing_lines(id)').eq('company_id', acme).eq('status', 'done').is('billing_lines', null)
check('billed visit leaves the not-invoiced list', !e46 && open?.length > 0 && !open.some((j) => j.id === job?.id), e46?.message ?? `${open?.length}`)
await S.sb.rpc('send_billing_doc', { did: iid })
const { error: e47 } = await P.sb.rpc('record_payment', { did: iid, amount: 45, method: 'cash', paid_on: today })
check('client cannot record a payment', !!e47)
const { error: e48 } = await S.sb.rpc('record_payment', { did: iid, amount: 45, method: 'cash', paid_on: today })
const { data: paid } = await P.sb.from('billing_docs').select('status').eq('id', iid).single()
check('payment marks the invoice paid', !e48 && paid?.status === 'paid', e48?.message ?? paid?.status)

// Leave nothing queued to send to fake addresses.
await A.sb.from('messages').update({ status: 'skipped' }).eq('company_id', acme).eq('status', 'queued')

console.log(`\n${results.filter(Boolean).length}/${results.length} passed. Test companies: "Smoke Acme ${run}", "Smoke Bob ${run}" (${bobco ? 'created' : 'missing'})`)
process.exit(results.every(Boolean) ? 0 : 1)
