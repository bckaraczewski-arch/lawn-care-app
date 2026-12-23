// The opening animation: a man mows across a dark cover in the app's own colors, and the cut unzips it from the back of
// his mower to uncover the app. Plain script, so it starts before the app's own code has loaded.
// src/lib/splash.ts calls `mowerIntro.ready()` when the first screen is waiting underneath.
// The man and mower are traced from the picture the owner supplied; his legs are drawn here so that they can walk.
;(() => {
  // Easy to tune ------------------------------------------------------------
  const PACE = 195 // Walking speed in drawing units a second (he is 180 tall). 150 strolls, 230 hurries.
  const MAX_SECONDS = 2.8 // On wide screens he speeds up just enough to cross in this time.
  const OPEN_SECONDS = 0.5 // How fast the last of the lawn pulls away once the mower has left.
  const CLIPPINGS = 150 // Grass clippings thrown a second.
  // Two versions while we choose: 'man' walks across; 'line' is just the mower, drawing one line.
  const STYLE = new URLSearchParams(location.search).get('intro') === 'line' ? 'line' : 'man'
  const GLIDE_SECONDS = 0.85 // 'line': how long the mower takes to cross
  const PART_SECONDS = 0.55 // 'line': how long the cover takes to open at any one point
  const COLOR = {
    cover: '#1c1c1f', stripe: '#222226', // two charcoals, like the passes on a mown lawn
    man: '#fff', farLeg: '#a9a9b2', mower: '#ff4d00', tyre: '#3a3a40', rim: '#fff',
    cut: '255, 77, 0', grass: ['#3ecf6e', '#2f9d55', '#7fe6a1'],
  }
  // -------------------------------------------------------------------------

  const el = document.getElementById('splash')
  if (!el || document.documentElement.classList.contains('no-intro')) return
  const canvas = el.querySelector('canvas')
  const ctx = canvas.getContext('2d')

  // Everything about him is in the picture's own coordinates. Ground is y 211.
  const MAN = new Path2D('M47.8 126.8C46.9 122.4 47.0 118.3 48.2 113.5C48.3 112.8 48.6 111.6 48.8 110.8C49.0 109.9 49.3 108.5 49.6 107.6C49.8 106.7 50.4 104.3 50.9 102.4C52.1 97.1 52.3 96.3 52.7 95.1C53.0 94.0 54.6 87.5 54.9 85.9C55.0 85.5 55.3 84.6 55.4 84.0C55.6 83.5 55.9 82.3 56.1 81.5C59.3 66.6 63.4 59.7 72.2 54.7C74.5 53.4 75.4 52.2 75.7 50.3C75.9 49.6 75.8 49.3 75.5 47.2C75.4 46.7 75.2 45.8 75.2 45.1C75.1 44.4 75.0 43.1 74.9 42.2C74.4 37.9 76.7 33.6 80.7 31.6C84.4 29.7 87.8 29.5 91.5 30.8C94.8 32.0 95.8 33.1 97.6 37.7C98.6 40.1 99.4 40.7 103.4 41.7C108.7 43.0 105.6 46.5 99.7 45.8C97.3 45.4 96.8 46.3 97.7 49.0C98.4 51.2 98.3 51.9 96.9 52.9C96.1 53.5 96.0 53.6 95.5 54.5C93.8 58.2 93.7 58.4 93.2 58.9C92.4 59.6 91.8 59.7 90.0 59.4C87.7 59.0 87.2 59.1 86.2 60.1C85.1 61.3 85.1 61.9 85.7 64.4C86.5 67.4 87.1 74.0 87.6 84.6C87.8 89.7 87.9 90.0 91.1 92.4C91.4 92.6 92.2 93.2 92.9 93.8C93.5 94.3 94.8 95.3 95.7 95.9C96.6 96.6 98.2 97.8 99.2 98.7C100.3 99.5 101.6 100.4 102.1 100.8C102.6 101.1 103.3 101.6 103.6 101.9C106.3 104.0 107.0 104.2 110.8 104.2C113.8 104.1 113.9 104.1 115.1 103.1C117.7 101.1 119.6 103.1 117.8 105.9C116.9 107.2 116.9 107.4 116.7 108.8C116.6 110.4 116.3 111.0 115.0 112.4C113.7 113.8 112.2 114.9 111.3 115.2C110.9 115.3 110.3 115.5 110.0 115.7L109.4 116.0L107.3 115.2C105.3 114.4 105.2 114.3 105.2 114.0C105.2 112.5 104.1 111.7 98.3 109.4C96.2 108.6 94.0 107.7 93.3 107.3C92.6 107.0 88.4 105.1 88.3 105.1C88.3 105.1 87.4 104.7 86.5 104.3C83.6 102.8 82.5 102.9 82.1 104.4C81.8 105.6 80.7 110.3 80.3 112.2C80.0 113.5 79.7 115.2 79.5 116.1C78.4 121.2 78.5 122.2 80.9 127.8L81.0 128.1L64.5 128.1L48.0 128.1L47.8 126.8Z')
  const MOWER = new Path2D('M196.2 210.0C196.2 210.0 196.5 209.0 196.9 208.0C198.2 203.9 198.1 201.3 196.6 197.1C195.0 192.8 190.7 188.9 186.2 187.9C184.0 187.4 179.1 187.6 177.6 188.3C177.1 188.5 176.3 188.8 175.8 189.0C174.5 189.6 172.4 191.0 171.5 192.1C170.4 193.2 169.3 194.6 169.1 195.1C167.8 197.7 167.3 199.4 167.0 202.0C166.7 205.4 165.9 205.6 159.6 204.4C158.7 204.3 156.7 203.9 155.2 203.7C153.7 203.4 151.3 203.0 149.9 202.8C148.6 202.5 146.9 202.2 146.2 202.1C145.6 202.0 144.2 201.7 143.2 201.4C142.1 201.2 140.5 200.9 139.5 200.7C138.5 200.5 136.9 200.2 136.0 200.0C135.1 199.8 133.4 199.5 132.2 199.3C128.0 198.7 124.9 197.7 123.1 196.3C121.5 195.1 120.9 193.3 120.6 188.6C120.5 187.4 120.2 184.8 120.1 183.0C119.9 181.2 119.7 179.3 119.7 178.8C119.5 177.1 119.2 174.3 119.0 172.6C118.9 171.6 118.6 169.5 118.4 168.0C118.1 164.9 117.9 163.6 117.4 161.2C116.2 154.7 116.4 152.4 118.3 151.6C119.4 151.1 120.9 151.5 125.8 153.5C127.0 154.0 129.7 155.0 132.1 155.9C133.3 156.3 134.4 156.7 134.7 156.8C135.1 157.0 136.4 157.5 140.3 158.8C141.2 159.1 142.1 159.5 142.3 159.6C142.5 159.7 143.4 160.0 144.2 160.3C145.1 160.6 146.8 161.2 148.0 161.7C149.2 162.2 150.9 162.8 151.8 163.1C159.0 165.7 162.0 167.1 163.3 168.3C163.4 168.4 163.9 168.7 164.2 169.0C164.6 169.2 165.7 170.1 166.7 171.0C167.8 171.9 169.2 173.0 170.0 173.6C170.7 174.2 171.8 175.1 172.4 175.5C173.0 176.0 173.9 176.7 174.5 177.2C175.1 177.7 176.1 178.5 176.8 179.1C178.6 180.5 179.4 180.8 179.9 180.3C180.6 179.5 180.1 178.8 178.0 177.1C177.4 176.5 176.6 175.9 176.4 175.7C175.9 175.3 173.1 173.1 170.6 171.2C169.8 170.6 168.9 169.8 168.6 169.6C168.2 169.3 167.6 168.8 167.1 168.4C165.4 167.2 165.0 166.9 163.8 165.9C162.7 165.0 160.5 163.3 158.3 161.6C157.8 161.2 157.0 160.5 156.5 160.2C155.2 159.1 151.9 156.6 151.0 155.9C150.5 155.6 149.9 155.1 149.6 154.9C149.3 154.6 147.8 153.4 146.2 152.2C144.7 151.0 143.1 149.7 142.6 149.3C140.5 147.6 136.4 144.5 132.7 141.6C131.2 140.5 129.3 139.1 128.5 138.4C127.1 137.4 124.9 135.6 123.0 134.2C122.6 133.8 121.7 133.2 121.1 132.7C120.4 132.2 119.5 131.5 119.1 131.2C116.5 129.2 116.1 128.9 112.6 126.1C111.5 125.3 110.3 124.4 109.9 124.1C107.0 121.9 105.5 119.9 105.1 117.7C105.0 117.0 105.2 113.8 105.3 113.5C105.3 113.5 106.5 113.9 107.9 114.5L110.5 115.5L110.1 115.7C108.2 116.5 109.2 118.7 112.7 121.2C113.0 121.4 113.5 121.8 113.8 122.0C114.3 122.5 115.8 123.3 116.2 123.2C116.7 123.2 116.7 122.2 116.1 120.9C115.7 120.1 115.7 120.0 115.7 118.8L115.7 117.6L116.5 116.1C116.9 115.3 117.5 114.4 117.8 114.1C118.8 113.0 119.5 112.2 119.8 111.7C120.4 110.8 121.7 109.7 122.2 109.8C123.3 109.9 122.7 110.9 119.5 114.6C118.7 115.6 118.1 116.6 117.4 117.8C117.0 118.5 117.0 119.3 117.5 120.2C117.7 120.6 118.1 121.3 118.3 121.7C119.8 124.6 120.8 125.4 122.7 125.2C124.4 125.0 125.1 125.5 129.8 129.2C131.5 130.6 132.6 131.6 133.0 132.4L133.5 133.2L133.4 134.8C133.3 137.0 133.6 137.3 137.8 140.6C140.9 142.9 141.2 143.2 143.4 144.9C144.6 145.8 146.2 147.1 147.0 147.7C147.8 148.3 148.8 149.1 149.3 149.4C149.8 149.8 150.8 150.6 151.5 151.2C152.2 151.7 153.8 153.0 154.9 153.9C157.0 155.5 157.9 156.2 159.4 157.4C159.8 157.7 160.6 158.3 161.1 158.8C161.7 159.2 162.5 159.8 162.9 160.1C163.3 160.4 164.3 161.2 165.2 161.8C166.0 162.5 167.5 163.7 168.6 164.5C171.8 167.0 172.4 167.5 173.2 168.2C173.7 168.6 174.9 169.5 176.0 170.4C178.6 172.4 181.3 174.5 182.4 175.3C184.2 176.8 185.4 177.2 188.6 177.4C192.5 177.6 193.0 178.1 193.3 182.5C193.5 186.0 193.8 186.4 197.0 187.4C197.6 187.6 198.7 188.0 199.4 188.2C202.1 189.1 206.5 190.2 207.3 190.2C208.8 190.2 209.5 188.6 208.6 187.2C208.1 186.4 207.6 186.2 205.0 186.1C201.0 186.0 200.7 185.6 200.5 181.2C200.4 179.0 200.4 178.6 200.1 177.7C199.6 176.2 199.6 174.3 200.2 173.1C201.0 171.6 201.9 171.2 204.6 171.0C207.0 170.9 207.5 170.6 208.0 168.9C208.5 167.2 210.0 166.9 219.6 167.2C225.4 167.4 226.9 167.8 229.7 169.8C231.0 170.7 232.1 171.1 234.6 171.6C239.2 172.4 241.6 173.9 242.9 176.6C243.8 178.4 243.8 178.9 242.8 179.9C241.7 181.0 241.7 181.5 242.8 181.9C244.0 182.3 244.2 183.2 244.3 186.9C244.5 193.1 243.8 194.0 239.3 194.0C237.0 194.0 236.1 194.3 236.1 195.1C236.1 195.9 236.7 196.1 240.2 196.6C243.6 197.0 245.7 197.4 246.5 197.6L247.1 197.9L247.1 198.9C247.1 199.7 247.0 200.1 246.7 201.0C245.8 203.7 245.8 206.6 246.7 209.2L247.0 210.1L221.6 210.1C207.7 210.1 196.2 210.1 196.2 210.0Z')
  const GROUND = 211
  const BACK = 117 // back of the grass bag: the zipper pull
  const FRONT = 271
  const HEEL = 10 // furthest his trailing foot reaches

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const rand = (a, b) => a + Math.random() * (b - a)
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n))

  let W, H, u, line, speed, period, blades
  let x = 0 // where the picture's left edge is on screen
  let walked = 0
  let scroll = 0
  let isReady = false
  let unzip = 0 // 0 while the app is still loading, 1 when the cut opens fully
  let leaving = 0
  let onShow = () => {}
  let last = 0
  let done = false
  const bits = []

  function layout() {
    const dpr = Math.min(3, devicePixelRatio || 1)
    const before = W ? x / W : null
    W = innerWidth
    H = innerHeight
    canvas.width = W * dpr
    canvas.height = H * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    u = Math.min(W / 300, H / 350)
    line = Math.round(H / 2 + 80 * u)
    speed = Math.max(PACE * u, (W + (FRONT - BACK) * u) / MAX_SECONDS)
    if (STYLE === 'line') {
      u = clamp(W * 0.28, 104, 170) / (FRONT - 104)
      line = Math.round(H / 2)
      speed = (W + (FRONT - BACK) * u) / GLIDE_SECONDS
    }
    period = 200 * u
    blades = Array.from({ length: 80 }, () => ({ h: rand(7, 15), lean: rand(-3.5, 3.5), color: COLOR.grass[(Math.random() * 3) | 0] }))
    x = before === null ? -FRONT * u : before * W
  }

  /** How far each side of the cut has pulled back, at a distance behind the mower. */
  function gap(d) {
    if (d <= 0) return 0
    if (STYLE === 'line') {
      const t = Math.min(1, d / speed / PART_SECONDS)
      return (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2) * (H / 2 + 12)
    }
    const far = d / u
    return unzip * 0.15 * far ** 1.24 * u + leaving ** 2 * H * (1 - Math.exp(-far / 60)) * 1.3
  }

  /** One side of the cover: everything above the cut, or everything below it. */
  function half(apex, dir, zip) {
    const p = new Path2D()
    const edge = new Path2D()
    const end = clamp(apex, 0, W)
    const far = dir < 0 ? -10 : H + 10
    p.moveTo(-10, far)
    for (let i = 0; i <= 90; i++) {
      const px = -4 + ((end + 4) * i) / 90
      const py = line + dir * gap(zip - px)
      p.lineTo(px, py)
      edge[i ? 'lineTo' : 'moveTo'](px, py)
    }
    // The halves overlap by a hair in front of the mower, so no seam shows before it is cut.
    p.lineTo(end, line - dir * 0.6)
    p.lineTo(W + 10, line - dir * 0.6)
    p.lineTo(W + 10, far)
    p.closePath()
    return { p, edge }
  }

  function drawCover(apex, zip = apex) {
    for (const dir of [-1, 1]) {
      const { p, edge } = half(apex, dir, zip)
      ctx.fillStyle = COLOR.cover
      ctx.fill(p)
      if (STYLE === 'man') {
        ctx.save()
        ctx.clip(p)
        ctx.fillStyle = COLOR.stripe
        for (let sx = -(scroll % period); sx < W; sx += period) ctx.fillRect(sx, 0, period / 2, H)
        ctx.restore()
      }
      if (apex <= 0) continue
      // The fresh cut glows orange at the mower and cools to a soft edge behind it.
      const heat = ctx.createLinearGradient(apex - 330 * u, 0, apex, 0)
      heat.addColorStop(0, 'rgba(255, 255, 255, 0.14)')
      heat.addColorStop(0.45, `rgba(${COLOR.cut}, 0.45)`)
      heat.addColorStop(1, `rgb(${COLOR.cut})`)
      ctx.strokeStyle = heat
      ctx.lineWidth = 1.8 * u
      ctx.lineCap = 'round'
      ctx.stroke(edge)
    }
    if (STYLE === 'line') return
    // Uncut grass still standing in front of the mower.
    const front = x + (FRONT - 5) * u
    const step = 5 * u
    for (let i = Math.floor(scroll / step); i * step - scroll < W + step; i++) {
      const bx = i * step - scroll
      if (bx < front) continue
      const b = blades[i % blades.length]
      ctx.strokeStyle = b.color
      ctx.lineWidth = 1.7 * u
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(bx, line)
      ctx.quadraticCurveTo(bx, line - b.h * 0.6 * u, bx + b.lean * u, line - b.h * u)
      ctx.stroke()
    }
  }

  /** A limb: thicker at one end than the other. */
  function limb(ax, ay, ar, bx, by, br) {
    const p = new Path2D()
    const a = Math.atan2(by - ay, bx - ax)
    p.arc(ax, ay, ar, a + Math.PI / 2, a - Math.PI / 2)
    p.arc(bx, by, br, a - Math.PI / 2, a + Math.PI / 2)
    p.closePath()
    return p
  }

  const SHOE = new Path2D('M-7 -8C-9 -4 -9.5 3 -9 8L22 8C23 4 19 2 13 0.5C9 -1 7 -4 7 -7Z')
  const STEP = 43 // half a stride
  const STRIDE = 175 // ground covered in two steps
  const STANCE = 0.57 // share of each stride a foot spends on the ground

  function leg(phase, hipX, hipY) {
    const t = ((phase % 1) + 1) % 1
    let fx, lift, tilt
    if (t < STANCE) {
      const s = t / STANCE
      fx = STEP - s * 2 * STEP
      const off = clamp((s - 0.62) / 0.38, 0, 1) ** 1.6 // heel peels up as he pushes off
      lift = off * 9
      tilt = s < 0.15 ? -0.3 * (1 - s / 0.15) : off * 0.7
    } else {
      const s = (t - STANCE) / (1 - STANCE)
      const e = s * s * (3 - 2 * s)
      fx = -STEP + e * 2 * STEP
      lift = 9 * (1 - s) + Math.sin(s * Math.PI) * 9
      tilt = 0.7 * (1 - s) ** 1.5 - 0.3 * s ** 2
    }
    const ax = hipX + fx
    const ay = GROUND - 8 - lift
    const A = 43
    const B = 42
    const d = Math.min(A + B - 0.4, Math.hypot(ax - hipX, ay - hipY))
    const dir = Math.atan2(ay - hipY, ax - hipX)
    const bend = Math.acos((A * A + d * d - B * B) / (2 * A * d))
    const kx = hipX + Math.cos(dir - bend) * A
    const ky = hipY + Math.sin(dir - bend) * A
    const shoe = new Path2D()
    shoe.addPath(SHOE, new DOMMatrix().translate(ax, ay).rotate((tilt * 180) / Math.PI))
    return [limb(hipX, hipY, 15.5, kx, ky, 10.5), limb(kx, ky, 10.5, ax, ay - 2, 8), shoe]
  }

  function wheel(cx, cy, r) {
    ctx.save()
    ctx.translate(cx, cy)
    const disc = (radius, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, 0, radius, 0, 7); ctx.fill() }
    disc(r, COLOR.tyre)
    disc(r * 0.66, COLOR.rim)
    ctx.rotate(walked / u / r)
    ctx.fillStyle = COLOR.tyre
    for (let i = 0; i < 5; i++) { ctx.rotate((Math.PI * 2) / 5); ctx.fillRect(-r * 0.06, 0, r * 0.12, r * 0.68) }
    disc(r * 0.24, COLOR.tyre)
    ctx.restore()
  }

  function drawMan() {
    const phase = walked / u / STRIDE
    const bob = Math.cos(phase * Math.PI * 4) * 2.5
    ctx.save()
    ctx.translate(x, line - GROUND * u)
    ctx.scale(u, u)
    const farLeg = leg(phase + 0.5, 65, 128 + bob)
    const nearLeg = leg(phase, 63, 128 + bob)
    const body = new Path2D()
    body.addPath(MAN, new DOMMatrix().translate(0, bob * 0.5))
    const paint = (parts, color) => {
      ctx.fillStyle = color
      for (const p of parts) ctx.fill(p)
    }
    // A dark rim keeps him clear of the words and cards he walks over.
    ctx.lineJoin = 'round'
    ctx.lineWidth = 5
    ctx.strokeStyle = '#0009'
    for (const p of [...farLeg, ...nearLeg, body, MOWER]) ctx.stroke(p)
    paint(farLeg, COLOR.farLeg)
    const shake = Math.sin(walked / u / 3) * 0.35
    ctx.translate(0, shake)
    ctx.fillStyle = COLOR.mower
    ctx.fill(MOWER, 'evenodd')
    ctx.translate(0, -shake)
    wheel(182.3, 201, 13.2)
    wheel(258.7, 203, 11)
    paint([...nearLeg, body], COLOR.man)
    ctx.restore()
  }

  function drawMower() {
    ctx.save()
    ctx.translate(x, line - (GROUND + 1) * u)
    ctx.scale(u, u)
    ctx.fillStyle = COLOR.mower
    ctx.fill(MOWER, 'evenodd')
    wheel(182.3, 201, 13.2)
    wheel(258.7, 203, 11)
    ctx.restore()
  }

  let owed = 0
  /** Moves the clippings on, then `drawClippings` paints most behind the mower and a few in front. */
  function clippings(dt) {
    const front = x + 235 * u
    if (front < W + 60 * u) owed += CLIPPINGS * (STYLE === 'line' ? 0.45 : 1) * dt
    for (; owed >= 1; owed--) {
      const ahead = Math.random() < 0.45
      bits.push({
        x: x + (ahead ? rand(262, 274) : rand(196, 250)) * u, y: line - rand(1, 7) * u,
        vx: (ahead ? rand(-20, 140) : rand(-170, 60)) * u, vy: -rand(80, 340) * u,
        near: Math.random() < 0.1, a: rand(0, 6), spin: rand(-12, 12), l: rand(4, 9) * u, w: rand(1.6, 2.4) * u, life: rand(0.6, 1.1),
        color: COLOR.grass[(Math.random() * 3) | 0],
      })
    }
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i]
      b.life -= dt
      b.vy += 560 * u * dt
      b.vx *= 1 - 1.2 * dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.a += b.spin * dt
      if (b.life <= 0 || b.y > line + 14 * u) bits.splice(i, 1)
    }
  }

  function drawClippings(near) {
    for (const b of bits) {
      if (b.near !== near) continue
      ctx.save()
      ctx.globalAlpha = Math.min(1, b.life * 5)
      ctx.translate(b.x, b.y)
      ctx.rotate(b.a)
      ctx.strokeStyle = b.color
      ctx.lineWidth = b.w
      ctx.lineCap = 'round'
      ctx.beginPath(); ctx.moveTo(-b.l / 2, 0); ctx.quadraticCurveTo(0, b.l * 0.2, b.l / 2, 0); ctx.stroke()
      ctx.restore()
    }
  }

  function show() {
    onShow()
    onShow = () => {}
  }

  function finish() {
    done = true
    show()
    try { sessionStorage.setItem('introPlayed', '1') } catch { /* private mode: it simply plays again */ }
    el.remove()
  }

  // 'line': the mower glides across, and the cover opens along its line a moment behind it.
  let pace = 1
  let zip = 0
  function frameLine(now) {
    if (done) return
    const dt = Math.min(0.05, (now - (last || now)) / 1000)
    last = now
    // Still loading: it eases to a stop mid-screen, wheels turning, then drives on.
    const room = W * 0.5 - (x + BACK * u)
    pace += ((isReady ? 1 : clamp(room / (W * 0.25), 0, 1)) - pace) * Math.min(1, dt * 12)
    x += speed * pace * dt
    walked += speed * dt
    const apex = x + BACK * u
    if (isReady) {
      if (apex > 0) zip = Math.min(apex, zip + speed * 1.7 * dt)
      if (zip > W * 0.1) show()
    }
    ctx.clearRect(0, 0, W, H)
    drawCover(apex, zip)
    clippings(dt)
    drawClippings(false)
    drawMower()
    drawClippings(true)
    if (skipped) {
      leaving += dt / 0.25
      el.style.opacity = Math.max(0, 1 - leaving)
    }
    if (zip > W * 0.9 || skipped) el.style.pointerEvents = 'none'
    if (leaving >= 1 || zip - W > speed * PART_SECONDS) return finish()
    requestAnimationFrame(frameLine)
  }

  function frame(now) {
    if (done) return
    const dt = Math.min(0.05, (now - (last || now)) / 1000)
    last = now
    const move = speed * dt
    walked += move
    // If the app is still loading he keeps mowing on the spot, with the ground passing under him.
    const hold = W * 0.8 - FRONT * u
    if (!isReady && x + move > hold) scroll += move
    else x += move
    if (isReady) unzip = Math.min(1, unzip + dt / 0.45)

    const apex = x + BACK * u
    if (apex > W * 0.4 && isReady) show()
    if (apex > W * 0.94 || skipped) {
      leaving = Math.min(1.1, leaving + dt / (skipped ? 0.35 : OPEN_SECONDS))
      el.style.pointerEvents = 'none'
    }
    ctx.clearRect(0, 0, W, H)
    drawCover(skipped ? W + 80 * u : apex)
    clippings(dt)
    drawClippings(false)
    if (skipped) ctx.globalAlpha = Math.max(0, 1 - leaving)
    drawMan()
    ctx.globalAlpha = 1
    drawClippings(true)
    if (leaving >= 1.1 && (skipped || x + HEEL * u > W)) return finish()
    requestAnimationFrame(frame)
  }

  let skipped = false
  let wantsSkip = false
  function skip() {
    wantsSkip = true
    if (isReady && !skipped) {
      skipped = true
      show()
    }
  }

  window.mowerIntro = {
    /** The app is on screen underneath. `cb` runs when it starts to be uncovered. */
    ready(cb) {
      if (isReady) return
      isReady = true
      onShow = cb
      if (calm) {
        show()
        el.style.transition = 'opacity .25s'
        el.style.opacity = '0'
        setTimeout(finish, 260)
      } else if (wantsSkip) skip()
    },
  }

  if (calm) return
  layout()
  addEventListener('resize', () => { if (!done) layout() })
  el.addEventListener('click', skip)
  el.style.background = 'none'
  document.documentElement.dataset.intro = STYLE
  requestAnimationFrame(STYLE === 'line' ? frameLine : frame)
})()
