import { formatDay } from './dates'
import { supabase } from './supabase'

export type MessageKind = 'reminder' | 'on_the_way' | 'completed' | 'custom'
export type MessageChannel = 'sms' | 'email' | 'portal'

export interface Template {
  company_id: string
  kind: MessageKind
  channel: MessageChannel
  subject: string
  body: string
  auto_send: boolean
}

export interface MessageRow {
  id: string
  kind: MessageKind
  channel: MessageChannel
  direction: 'in' | 'out'
  read_at: string | null
  to_address: string
  subject: string
  body: string
  status: 'queued' | 'sent' | 'sent_from_phone' | 'failed' | 'skipped'
  error: string | null
  created_at: string
}

export const KIND_LABEL: Record<MessageKind, string> = {
  reminder: 'Visit reminder',
  on_the_way: 'On the way',
  completed: 'Job complete',
  custom: 'Message',
}

export interface TemplateVars {
  client: string
  company: string
  service: string
  date: string
  address: string
}

/** Same placeholders as the database's render_template(). */
export function render(text: string, v: TemplateVars) {
  return text
    .replaceAll('{client}', v.client.split(' ')[0] ?? '')
    .replaceAll('{company}', v.company)
    .replaceAll('{service}', v.service.toLowerCase())
    .replaceAll('{date}', formatDay(v.date, { weekday: 'long', month: 'long', day: 'numeric' }))
    .replaceAll('{address}', v.address)
}

/** Opens the phone's own texting app with the message filled in. */
export function smsHref(phone: string, body: string) {
  const num = phone.replace(/[^\d+]/g, '')
  // "?&body=" is understood by both iOS and Android.
  return `sms:${num}?&body=${encodeURIComponent(body)}`
}

const CACHE_KEY = (companyId: string) => `templates:${companyId}`

/** SMS templates, cached on the device so crews can text while offline. */
export async function loadSmsTemplates(companyId: string): Promise<Template[]> {
  const { data, error } = await supabase.from('message_templates').select('*').eq('company_id', companyId).eq('channel', 'sms')
  if (!error && data) {
    localStorage.setItem(CACHE_KEY(companyId), JSON.stringify(data))
    return data as Template[]
  }
  return JSON.parse(localStorage.getItem(CACHE_KEY(companyId)) ?? '[]') as Template[]
}
