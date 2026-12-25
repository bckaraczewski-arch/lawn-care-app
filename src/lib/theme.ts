import { APP_NAME } from './brand'

export const DEFAULT_ACCENT = '#FF4D00'
export const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)

/** Relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Black or white, whichever reads better on the color. */
export const textOn = (hex: string) => (luminance(hex) > 0.179 ? '#0A0A0A' : '#FFFFFF')

/** Recolors the app with the company's accent, and remembers it for the next opening animation. */
export function applyTheme(accent?: string, appName?: string) {
  const root = document.documentElement.style
  if (isHex(accent) && accent.toUpperCase() !== DEFAULT_ACCENT) {
    root.setProperty('--orange', accent)
    root.setProperty('--orange-2', `color-mix(in srgb, ${accent} 86%, #fff)`)
    root.setProperty('--on-orange', textOn(accent))
    root.setProperty('--on-mark', textOn(accent))
    root.setProperty('--accent-text', luminance(accent) < 0.2 ? `color-mix(in srgb, ${accent} 50%, #fff)` : accent)
  } else for (const v of ['--orange', '--orange-2', '--on-orange', '--on-mark', '--accent-text']) root.removeProperty(v)
  document.title = appName || APP_NAME
  try {
    if (isHex(accent)) localStorage.setItem('accent', accent)
    else localStorage.removeItem('accent')
  } catch { /* storage blocked: the opening animation keeps the standard color */ }
}
