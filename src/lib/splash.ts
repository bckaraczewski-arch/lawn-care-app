// The opening animation. Its markup and styles live in index.html so it shows before any script
// loads: mowers stripe a lawn across the screen while the app signs in. `revealApp` is called when
// the first real screen is ready, and a second pass of mowers cuts the stripes away to uncover it.

const INTRO_MS = 1700 // Let the mowing finish before leaving, even when the app loads instantly.
const LEAVE_MS = 1800
const GIVE_UP_MS = 12000 // Never hide a stuck loading screen behind the animation.

const root = document.documentElement
let started = false
let skip = () => {}
let markRevealed = () => {}

/** Resolves as the first screen comes into view. Number roll-ups wait for it. */
export const revealed = new Promise<void>((resolve) => { markRevealed = resolve })

export function revealApp() {
  if (started) return
  started = true
  const el = document.getElementById('splash')
  if (!el || root.classList.contains('no-intro')) {
    el?.remove()
    root.classList.remove('opening')
    return markRevealed()
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const leave = () => {
    clearTimeout(wait)
    try { sessionStorage.setItem('introPlayed', '1') } catch { /* storage blocked: it plays again next time */ }
    skip = () => {}
    el.classList.add('leaving')
    root.classList.replace('opening', 'entering')
    setTimeout(markRevealed, calm ? 0 : 850) // By now the first stripes have cleared most of the screen.
    setTimeout(() => el.remove(), calm ? 250 : LEAVE_MS)
    setTimeout(() => root.classList.remove('entering'), 2500)
  }
  const wait = setTimeout(leave, calm ? 0 : Math.max(0, INTRO_MS - performance.now()))
  skip = leave
}

// A tap skips the rest of the intro once the app is ready behind it.
document.getElementById('splash')?.addEventListener('click', () => skip())
setTimeout(revealApp, GIVE_UP_MS)
