// The opening animation itself is public/intro.js, which starts before this code has loaded.
// `revealApp` is called when the first real screen is ready to be uncovered.

declare global {
  interface Window { mowerIntro?: { ready: (onShow: () => void) => void } }
}

const GIVE_UP_MS = 12000 // Never hide a stuck loading screen behind the animation.

let started = false
let markRevealed = () => {}

/** Resolves as the first screen comes into view. Number roll-ups and chart lines wait for it. */
export const revealed = new Promise<void>((resolve) => { markRevealed = resolve })

export function revealApp() {
  if (started) return
  started = true
  const show = () => {
    document.documentElement.classList.remove('opening')
    markRevealed()
  }
  if (window.mowerIntro) window.mowerIntro.ready(show)
  else {
    document.getElementById('splash')?.remove()
    show()
  }
}

setTimeout(revealApp, GIVE_UP_MS)
