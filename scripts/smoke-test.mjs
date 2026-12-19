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
// Leave nothing queued to send to fake addresses.
await A.sb.from('messages').update({ status: 'skipped' }).eq('company_id', acme).eq('status', 'queued')

console.log(`\n${results.filter(Boolean).length}/${results.length} passed. Test companies: "Smoke Acme ${run}", "Smoke Bob ${run}" (${bobco ? 'created' : 'missing'})`)
process.exit(results.every(Boolean) ? 0 : 1)
