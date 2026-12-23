// The opening animation. Its markup and styles live in index.html so it shows before any script
// loads: a lawn is mown across the screen while the app signs in. `revealApp` is called when the
// first real screen is ready, and the stripes drive off to uncover it.

const INTRO_MS = 1350 // Let the mowing finish before leaving, even when the app loads instantly.
const LEAVE_MS = 1000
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
  if (!el) {
    root.classList.remove('opening')
    return markRevealed()
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const leave = () => {
    clearTimeout(wait)
    skip = () => {}
    el.classList.add('leaving')
    root.classList.replace('opening', 'entering')
    setTimeout(markRevealed, calm ? 0 : 450) // By now the stripes have cleared the top of the screen.
    setTimeout(() => el.remove(), calm ? 250 : LEAVE_MS)
    setTimeout(() => root.classList.remove('entering'), 2000)
  }
  const wait = setTimeout(leave, calm ? 0 : Math.max(0, INTRO_MS - performance.now()))
  skip = leave
}

// A tap skips the rest of the intro once the app is ready behind it.
document.getElementById('splash')?.addEventListener('click', () => skip())
setTimeout(revealApp, GIVE_UP_MS)
