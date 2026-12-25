// Supabase Edge Function: sends queued client emails through Resend.
// Runs every few minutes from the scheduler (see supabase/migrations/0006_message_scheduler.sql).
//
// Secrets (Supabase dashboard > Edge Functions > Secrets):
//   RESEND_API_KEY   from resend.com
//   EMAIL_FROM       e.g. "Updates <updates@yourdomain.com>" (domain verified in Resend)
//   CRON_SECRET      any long random string; the scheduler sends it in the Authorization header
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
import { createClient } from 'npm:@supabase/supabase-js@2'

const BATCH = 50
const MAX_ATTEMPTS = 5
/** Older than this, a reminder or "job done" note is out of date and would only confuse the client. */
const MAX_AGE_HOURS = 24

/** `"Smith & Sons, Inc." <updates@example.com>`: the company's name on the shared sending address. */
function sender(from: string, company: string | undefined) {
  const address = from.match(/<([^>]+)>/)?.[1] ?? from.trim()
  return company ? `"${company.replace(/["\\\r\n]/g, '')}" <${address}>` : from
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET')
  if (!secret || req.headers.get('Authorization') !== `Bearer ${secret}`) {
    return new Response('unauthorized', { status: 401 })
  }
  const resendKey = Deno.env.get('RESEND_API_KEY')
  const from = Deno.env.get('EMAIL_FROM')
  if (!resendKey || !from) return new Response('RESEND_API_KEY and EMAIL_FROM must be set', { status: 500 })

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  // Queue the day's reminders (no-op if already queued).
  await db.rpc('queue_tomorrow_reminders')

  // Messages pile up while email isn't set up yet. Don't send clients weeks-old news on the first run.
  await db
    .from('messages')
    .update({ status: 'skipped', error: 'Too old to send' })
    .eq('status', 'queued')
    .eq('channel', 'email')
    .lt('created_at', new Date(Date.now() - MAX_AGE_HOURS * 3600e3).toISOString())

  const { data: queued, error } = await db
    .from('messages')
    .select('id, company_id, to_address, subject, body, attempts, companies(name, reply_to_email)')
    .eq('status', 'queued')
    .eq('channel', 'email')
    .order('created_at')
    .limit(BATCH)
  if (error) return new Response(error.message, { status: 500 })

  let sent = 0
  for (const m of queued ?? []) {
    const company = m.companies as unknown as { name: string; reply_to_email: string | null } | null
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': m.id },
      body: JSON.stringify({
        from: sender(from, company?.name),
        to: [m.to_address],
        reply_to: company?.reply_to_email || undefined,
        subject: m.subject,
        text: m.body,
      }),
    })
    if (res.ok) {
      await db.from('messages').update({ status: 'sent', sent_at: new Date().toISOString(), error: null }).eq('id', m.id)
      sent++
    } else if (res.status === 429) {
      break // sending too fast: the rest go out on the next run, a few minutes from now
    } else {
      const attempts = m.attempts + 1
      const detail = (await res.text()).slice(0, 500)
      await db
        .from('messages')
        .update({ attempts, error: detail, status: attempts >= MAX_ATTEMPTS || res.status === 422 ? 'failed' : 'queued' })
        .eq('id', m.id)
    }
  }
  return Response.json({ processed: queued?.length ?? 0, sent })
})
