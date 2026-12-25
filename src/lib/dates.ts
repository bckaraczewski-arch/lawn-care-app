/** Dates are handled as local YYYY-MM-DD strings to match Postgres `date` columns. */
export function toISODate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(s: string, n: number): string {
  const d = parseISODate(s)
  d.setDate(d.getDate() + n)
  return toISODate(d)
}

export const today = () => toISODate(new Date())

/** First day of the week containing s. startDay: 0 = Sunday, 1 = Monday, as the owner chose. */
export function weekStart(s: string, startDay = 1): string {
  const d = parseISODate(s)
  const offset = (d.getDay() - startDay + 7) % 7
  return addDays(s, -offset)
}

export function formatDay(s: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return parseISODate(s).toLocaleDateString(undefined, opts)
}

export const money = (n: number) =>
  Number(n).toLocaleString(undefined, { style: 'currency', currency: 'USD' })
