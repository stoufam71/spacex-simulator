// What Crew Dragon's three touchscreens show: pointing, the flight plan with a map, and the systems. Drawn after photos of the real ones, with the flight's own numbers.
import { guide } from './guidance.ts'
import { $, phaseName, phasesOf } from './hud.ts'
import { closing, fromDepot, portOf } from './moon.ts'
import { EARTH, gravity, type State } from './sim.ts'
import { deg, VEHICLES } from './vehicles.ts'

export const W = 512, H = 340 // one screen, in its own units
export const SHARP = 1.75 // pixels in each
const INK = '#ffffff', DIM = '#a3b3dc', GREEN = '#a6f05a', BLUE = '#62b8ff', AMBER = '#ffb347', RED = '#ff5a4a', LINE = 'rgba(200, 215, 255, .32)', DARK = 'rgba(8, 12, 42, .72)'
const X = 206, Y = 146 // the middle of the pointing ring
const BAR = 296 // where the bar at the bottom starts
export const PICTURE = { x: X - 198, y: Y - 144, w: 396, h: 288 } // where the docking camera shows, on the left screen behind the ring
const MAP = { x: 246, y: 46, w: 258, h: 212 }

// Rough coasts, in degrees east and north
const LAND = [
  [-168, 66, -156, 71, -128, 70, -110, 68, -95, 69, -82, 68, -78, 62, -92, 58, -82, 52, -79, 55, -77, 62, -65, 60, -56, 52, -66, 45, -70, 42, -76, 36, -81, 31, -80, 25, -84, 30, -97, 27, -97, 20, -90, 21, -88, 16, -83, 10, -78, 8, -86, 12, -105, 20, -112, 29, -117, 33, -124, 41, -125, 49, -136, 58, -152, 59, -164, 55],
  [-78, 8, -72, 12, -60, 8, -50, 0, -35, -6, -39, -16, -48, -27, -58, -36, -65, -42, -68, -53, -74, -50, -72, -32, -70, -18, -81, -5],
  [-55, 60, -45, 60, -22, 70, -18, 80, -45, 82, -68, 78, -54, 70],
  [-17, 15, -16, 24, -6, 35, 10, 37, 11, 33, 32, 31, 43, 12, 51, 11, 40, -4, 40, -16, 33, -26, 27, -34, 18, -34, 12, -17, 13, -5, 9, 4, -8, 5],
  [-9, 37, -9, 43, -1, 44, 2, 51, 9, 55, 8, 58, 5, 61, 15, 69, 28, 71, 42, 67, 60, 69, 73, 73, 105, 78, 140, 73, 178, 69, 178, 64, 162, 58, 156, 51, 142, 59, 135, 54, 141, 47, 129, 41, 127, 35, 121, 39, 122, 30, 110, 20, 107, 10, 103, 2, 99, 10, 92, 22, 80, 14, 77, 8, 72, 20, 60, 25, 55, 17, 44, 13, 35, 30, 36, 37, 27, 37, 22, 37, 13, 45, 18, 40, 9, 44, 3, 42],
  [114, -22, 122, -17, 131, -12, 136, -12, 142, -11, 146, -19, 153, -27, 150, -37, 140, -38, 131, -32, 115, -34],
  [-5, 50, 1, 52, -3, 58, -6, 56], [130, 32, 140, 36, 142, 44, 137, 36], [44, -25, 50, -16, 47, -25], [96, 5, 105, -5, 116, -8, 106, -7], [109, 1, 118, 6, 116, -4], [131, -1, 150, -9, 140, -8], [173, -35, 178, -38, 168, -46], [-24, 64, -14, 65, -19, 63],
  [-180, -76, -150, -77, -100, -73, -62, -65, -60, -73, -20, -72, 30, -69, 90, -66, 150, -68, 180, -72, 180, -80, -180, -80],
]
const mapAt = (lon: number, lat: number) => [MAP.x + ((lon + 180) / 360) * MAP.w, MAP.y + ((82 - lat) / 160) * MAP.h]

/** Where on the Earth, `u` degrees along an orbit that crosses the equator at `node`. */
function below(u: number, node: number) {
  const lean = 51.6 * deg
  const lon = node + Math.atan2(Math.cos(lean) * Math.sin(u * deg), Math.cos(u * deg)) / deg
  return [((((lon + 180) % 360) + 360) % 360) - 180, Math.asin(Math.sin(lean) * Math.sin(u * deg)) / deg]
}
const CAPE = 37.5, NODE = -106.1 // the Cape lies that far along the orbit, going north-east
/** How far along the orbit the flight is, the stretch of it to draw, and where that orbit crosses the equator. */
function track(s: State) {
  if (s.id !== 'dragon' || s.escaped) { const u = CAPE + s.x / EARTH / deg; return { u, from: CAPE, to: CAPE + 360, node: NODE } }
  if (s.phase === 'docking') { const u = CAPE + (s.t / 5560) * 360; return { u, from: u - 180, to: u + 180, node: NODE - s.t / 239.3 } } // the Earth turns below
  const left = s.phase === 'retro' ? 155 : Math.max(0, VEHICLES.dragon.target.x - s.x) / EARTH / deg // it comes down half an orbit after the burn
  return { u: CAPE - left, from: CAPE - 155, to: CAPE, node: NODE }
}

type Pen = CanvasRenderingContext2D
function say(c: Pen, text: string, x: number, y: number, size: number, color = INK, align: CanvasTextAlign = 'left', most = 470) {
  c.font = `${size > 30 ? 400 : 600} ${size}px Lato, "Segoe UI", Roboto, "Helvetica Neue", sans-serif`
  c.textAlign = align
  c.fillStyle = color
  c.fillText(text, x, y, most)
}
function line(c: Pen, ...points: number[]) { c.beginPath(); for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]); c.stroke() }
function ring(c: Pen, x: number, y: number, r: number, from = 0, to = 7) { c.beginPath(); c.arc(x, y, r, from, to); c.stroke() }
function disc(c: Pen, x: number, y: number, r: number, color: string | CanvasGradient) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = color; c.fill() }
function box(c: Pen, x: number, y: number, w: number, h: number, fill: string, edge = '', r = 3) { c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill(); if (edge) { c.strokeStyle = edge; c.lineWidth = 1.2; c.stroke() } }

/** Everything that never changes. With `live`, the frame around the pointing ring is see-through. */
function still(live: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = W * 3 * SHARP
  canvas.height = H * SHARP
  const c = canvas.getContext('2d')!
  c.scale(SHARP, SHARP)
  for (let i = 0; i < 3; i++) {
    c.save()
    c.translate(W * i, 0)
    c.beginPath(); c.rect(0, 0, W, H); c.clip()
    const back = c.createLinearGradient(W, 0, 0, H)
    back.addColorStop(0, '#1c2686')
    back.addColorStop(0.5, '#121a58')
    back.addColorStop(1, '#0a1036')
    c.fillStyle = back
    c.fillRect(0, 0, W, H)
    // The bar at the bottom: folder, settings, then the state of the flight
    c.fillStyle = DARK
    c.fillRect(0, BAR, W, H - BAR)
    c.strokeStyle = LINE
    c.lineWidth = 1
    line(c, 0, BAR, W, BAR)
    line(c, 78, BAR + 8, 78, H - 8)
    c.fillStyle = '#c4cfe8'
    c.fillRect(14, BAR + 16, 22, 15); c.fillRect(14, BAR + 12, 10, 5)
    disc(c, 25, BAR + 24, 4, '#1a2350')
    c.strokeStyle = '#c4cfe8'
    c.lineWidth = 2.5
    ring(c, 57, BAR + 22, 7)
    for (let a = 0; a < 360; a += 45) line(c, 57 + 8 * Math.cos(a * deg), BAR + 22 + 8 * Math.sin(a * deg), 57 + 11 * Math.cos(a * deg), BAR + 22 + 11 * Math.sin(a * deg))
    c.strokeStyle = BLUE
    c.lineWidth = 1.5
    for (const x of [448, 488]) { ring(c, x, BAR + 22, 8); ring(c, x, BAR + 22, 4) }
    if (i) { // a column of pages on the left
      c.fillStyle = DARK
      c.fillRect(0, 0, 36, BAR)
      c.strokeStyle = INK
      c.lineWidth = 2
      for (const y of [14, 19, 24]) line(c, 11, y, 25, y)
      for (let k = 0; k < 6; k++) {
        const on = k === i
        c.strokeStyle = on ? INK : DIM
        c.lineWidth = 1.5
        ring(c, 18, 56 + k * 41, 6)
        c.fillStyle = on ? BLUE : 'rgba(163, 179, 220, .5)'
        c.fillRect(8, 68 + k * 41, 20, 2.5)
      }
      c.strokeStyle = LINE
      c.lineWidth = 1
      line(c, 36, 34, W, 34)
    }
    c.restore()
  }

  // Left: the pointing ring in its frame
  c.save()
  if (live) {
    c.globalCompositeOperation = 'destination-out'
    box(c, 8, 6, 392, 284, '#000', '', 10)
    c.globalCompositeOperation = 'source-over'
    c.beginPath(); c.roundRect(8, 6, 392, 284, 10); c.arc(X, Y, 112, 0, 7)
    c.fillStyle = 'rgba(52, 78, 140, .42)' // tinted, but clear inside the ring
    c.fill('evenodd')
  }
  box(c, 8, 6, 392, 284, live ? 'transparent' : 'rgba(96, 134, 190, .30)', 'rgba(150, 180, 230, .35)', 10)
  c.strokeStyle = LINE
  c.lineWidth = 1.2
  for (const a of [38, 62, 118, 142, 218, 242, 298, 322]) line(c, X + 124 * Math.cos(a * deg), Y + 124 * Math.sin(a * deg), X + 168 * Math.cos(a * deg), Y + 168 * Math.sin(a * deg))
  const deep = c.createRadialGradient(X, Y, 8, X, Y, 112)
  deep.addColorStop(0, '#4668a4')
  deep.addColorStop(0.42, '#1a2658')
  deep.addColorStop(1, '#0b1034')
  if (!live) disc(c, X, Y, 112, deep)
  c.strokeStyle = INK
  c.lineWidth = 2
  ring(c, X, Y, 112)
  c.strokeStyle = 'rgba(200, 215, 255, .5)'
  c.lineWidth = 1.2
  for (const a of [-90, 0, 90, 180]) ring(c, X, Y, 121, (a - 22) * deg, (a + 22) * deg)
  for (const a of [0, 180]) ring(c, X, Y, 66, (a - 48) * deg, (a + 48) * deg)
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    line(c, X + sx * 34, Y + sy * 22, X + sx * 34, Y + sy * 34, X + sx * 20, Y + sy * 34)
    line(c, X + sx * 116, Y + sy * 84, X + sx * 116, Y + sy * 98, X + sx * 102, Y + sy * 98)
  }
  for (const [name, x, y, turn] of [['ROLL', X, Y - 112, 0], ['PITCH', X + 112, Y, 90], ['YAW', X, Y + 112, 0], ['P  Y  R', X - 112, Y, 90]] as const) {
    c.save()
    c.translate(x, y)
    c.rotate(turn * deg)
    box(c, -22, -7, 44, 14, '#0b1034', INK)
    say(c, name, 0, 4, 11, INK, 'center')
    c.restore()
  }
  // The dials in the corners: g-force, thrusters, the Earth and the wheel for flying by hand
  disc(c, 50, 48, 38, DARK)
  disc(c, 362, 48, 34, DARK)
  disc(c, 362, 246, 34, DARK)
  c.strokeStyle = LINE
  c.lineWidth = 1.2
  ring(c, 50, 48, 38); ring(c, 362, 48, 34); ring(c, 362, 48, 14); ring(c, 362, 246, 34)
  c.strokeStyle = 'rgba(150, 170, 215, .75)'
  c.lineWidth = 5
  ring(c, 362, 246, 24)
  for (const a of [90, 210, 330]) line(c, 362 + 9 * Math.cos(a * deg), 246 + 9 * Math.sin(a * deg), 362 + 23 * Math.cos(a * deg), 246 + 23 * Math.sin(a * deg))
  ring(c, 362, 246, 7)
  disc(c, 52, 240, 44, '#0a0e2a')
  c.strokeStyle = DIM
  c.lineWidth = 1.2
  for (let a = 0; a < 360; a += 8) line(c, 52 + 39 * Math.cos(a * deg), 240 + 39 * Math.sin(a * deg), 52 + 43 * Math.cos(a * deg), 240 + 43 * Math.sin(a * deg))
  box(c, 106, 262, 58, 25, DARK)
  say(c, 'FRAME', 135, 272, 8, DIM, 'center')
  say(c, 'LVLH', 135, 283, 11, INK, 'center')
  box(c, 252, 262, 58, 25, DARK)
  say(c, 'CAMERA', 281, 272, 8, DIM, 'center')
  say(c, live ? 'Forward' : 'Virtual', 281, 283, 11, INK, 'center')
  say(c, 'FLIGHT COMMANDS', 408, 24, 11, DIM, 'left', 98)
  say(c, 'ALERT ACTIVITY', 408, 88, 11, DIM, 'left', 98)
  if (!live) box(c, 406, 208, 100, 80, 'rgba(70, 95, 160, .25)', LINE)
  if (!live) for (const [k, name] of ['RESET', 'START'].entries()) { box(c, 411 + k * 47, 254, 43, 26, DARK, LINE); say(c, name, 432.5 + k * 47, 271, 10, INK, 'center') }
  c.restore()

  // Middle: the map
  c.save()
  c.translate(W, 0)
  c.beginPath(); c.rect(MAP.x, MAP.y, MAP.w, MAP.h); c.clip()
  c.fillStyle = '#0c1130'
  c.fillRect(MAP.x, MAP.y, MAP.w, MAP.h)
  const ground = c.createLinearGradient(0, MAP.y, 0, MAP.y + MAP.h)
  ground.addColorStop(0, '#dfe7f6')
  ground.addColorStop(0.35, '#8ea2cc')
  ground.addColorStop(1, '#5d70a2')
  c.fillStyle = ground
  for (const coast of LAND) { c.beginPath(); for (let i = 0; i < coast.length; i += 2) { const [x, y] = mapAt(coast[i], coast[i + 1]); c.lineTo(x, y) } c.fill() }
  c.strokeStyle = 'rgba(200, 215, 255, .10)'
  c.lineWidth = 1
  for (let lon = -150; lon < 180; lon += 30) { const [x] = mapAt(lon, 0); line(c, x, MAP.y, x, MAP.y + MAP.h) }
  for (const lat of [-60, -30, 0, 30, 60]) { const [, y] = mapAt(0, lat); line(c, MAP.x, y, MAP.x + MAP.w, y) }
  c.restore()
  box(c, W + MAP.x, 264, 124, 24, DARK, LINE)
  say(c, 'GROUND TRACK', W + MAP.x + 62, 280, 11, INK, 'center')

  // Right: the Earth's edge and the orbit above it
  c.save()
  c.translate(W * 2, 0)
  c.beginPath(); c.rect(MAP.x, MAP.y, MAP.w, 242); c.clip()
  c.fillStyle = '#090d28'
  c.fillRect(MAP.x, MAP.y, MAP.w, 242)
  const air = c.createRadialGradient(GLOBE.x, GLOBE.y, GLOBE.r, GLOBE.x, GLOBE.y, GLOBE.r + 34)
  air.addColorStop(0, 'rgba(98, 184, 255, .65)')
  air.addColorStop(1, 'rgba(98, 184, 255, 0)')
  disc(c, GLOBE.x, GLOBE.y, GLOBE.r + 34, air)
  disc(c, GLOBE.x, GLOBE.y, GLOBE.r, '#33467c')
  c.strokeStyle = '#4f9bff'
  c.lineWidth = 3.5
  ring(c, GLOBE.x, GLOBE.y, GLOBE.r + GLOBE.orbit)
  c.restore()
  return canvas
}
const GLOBE = { x: 375, y: 560, r: 320, orbit: 130 }

const base: HTMLCanvasElement[] = [] // without and with the docking camera
let before = { t: 0, vx: 0, vy: 0 }
let load = 1 // g the crew feels

/** With `live`, the left screen is see-through behind the ring, for the docking camera's picture. */
export function drawScreens(c: Pen, s: State, live = false) {
  const read = (id: string) => $(id).textContent ?? ''
  const step = s.t - before.t
  if (step > 0 && step < 3) {
    const now = Math.hypot((s.vx - before.vx) / step, (s.vy - before.vy) / step + gravity(s.y) - s.vx ** 2 / (EARTH + s.y)) / 9.81
    if (now < 30) load += (now - load) * 0.5 // more is a cut to another part of the flight
  }
  before = { t: s.t, vx: s.vx, vy: s.vy }
  const want = guide(s).tilt
  const off = Math.atan2(Math.sin(want - s.tilt), Math.cos(want - s.tilt)) / deg
  const angle = (n: number) => `${(Math.abs(n) < 0.05 ? 0 : n).toFixed(1)}°`

  c.setTransform(1, 0, 0, 1, 0, 0)
  c.clearRect(0, 0, W * 3 * SHARP, H * SHARP)
  c.drawImage(base[+live] ??= still(live), 0, 0)
  c.scale(SHARP, SHARP)
  c.textBaseline = 'alphabetic'
  for (let i = 0; i < 3; i++) {
    say(c, 'CURRENT STATE', W * i + 90, BAR + 15, 9, DIM)
    say(c, phaseName(s), W * i + 90, BAR + 32, 14, INK, 'left', 118)
    box(c, W * i + 216, BAR + 6, 112, 32, 'rgba(150, 172, 215, .55)')
    say(c, s.result?.ok === false ? 'Mission ended' : s.id !== 'dragon' ? 'On the rocket' : s.docked > 0 ? 'Docked' : s.trunk ? 'Trunk attached' : s.chutes ? 'Parachutes out' : 'Trunk released', W * i + 272, BAR + 27, 13, INK, 'center', 104)
    say(c, 'CONTROL', W * i + 340, BAR + 15, 9, DIM)
    say(c, s.assisted ? 'Assisted' : 'Manual', W * i + 340, BAR + 32, 14, INK, 'left', 90)
  }

  // Left: which way the capsule points, and which way it should
  say(c, `${load.toFixed(2)}`, 50, 54, 24, INK, 'center', 56)
  say(c, 'G-FORCE', 50, 32, 8, DIM, 'center')
  say(c, 'g', 50, 68, 12, DIM, 'center')
  c.strokeStyle = load > 5 ? AMBER : BLUE
  c.lineWidth = 3
  ring(c, 50, 48, 34, 0.75 * Math.PI, (0.75 + 1.5 * Math.min(1, load / 8)) * Math.PI)
  for (const [x, y, error, rate] of [[X, Y - 84, 0, 0], [X + 84, Y + 2, off, s.spin / deg], [X, Y + 82, 0, 0]]) { // the flight is in one plane, so only the pitch changes
    if (live) box(c, x - 25, y - 14, 50, 31, DARK)
    say(c, angle(error), x, y, 15, GREEN, 'center')
    say(c, `${angle(rate)}/s`, x, y + 13, 11, BLUE, 'center')
  }
  if (live) box(c, X - 105, Y - 26, 46, 53, DARK)
  for (const [k, n] of [s.tilt / deg, 0, 0].entries()) say(c, angle(n), X - 102, Y - 12 + k * 17, 13)
  c.strokeStyle = INK
  c.lineWidth = 1.8
  ring(c, X, Y, 12)
  c.lineWidth = 1
  line(c, X - 7, Y, X + 7, Y); line(c, X, Y - 7, X, Y + 7)
  c.strokeStyle = GREEN
  c.lineWidth = 2.5
  const aim = Y + Math.max(-58, Math.min(58, off * 2.5))
  line(c, X - 14, aim + 3, X - 5, aim + 3, X, aim - 5, X + 5, aim + 3, X + 14, aim + 3)
  for (const a of [45, 135, 225, 315]) { // pairs of thrusters, and the main engines in the middle
    const east = a < 90 || a > 270, low = a < 180
    const on = !s.result && ((s.rcs > 0.02 && east === low) || (s.rcs < -0.02 && east !== low) || (east ? s.pushX < -0.01 : s.pushX > 0.01) || (low ? s.pushY > 0.01 : s.pushY < -0.01))
    for (const b of [-13, 13]) disc(c, 362 + 25 * Math.cos((a + b) * deg), 48 + 25 * Math.sin((a + b) * deg), on ? 3.4 : 2.2, on ? BLUE : '#dfe7f6')
    disc(c, 362 + 6 * Math.cos(a * deg), 48 + 6 * Math.sin(a * deg), 2.8, s.power > 0.05 && !s.result ? AMBER : '#dfe7f6')
  }
  c.save() // the ball: the ground is the dark half
  c.translate(52, 240)
  c.beginPath(); c.arc(0, 0, 37, 0, 7); c.clip()
  const ball = c.createRadialGradient(-8, -12, 4, 0, 0, 38)
  ball.addColorStop(0, '#d5dfef')
  ball.addColorStop(1, '#66799c')
  c.fillStyle = ball
  c.fillRect(-38, -38, 76, 76)
  c.rotate(-s.tilt)
  c.fillStyle = 'rgba(20, 30, 70, .55)'
  c.fillRect(-40, 0, 80, 40)
  c.strokeStyle = 'rgba(255, 255, 255, .75)'
  c.lineWidth = 1.2
  line(c, -40, 0, 40, 0)
  for (const k of [-1, 1]) { c.beginPath(); c.ellipse(0, 0, 18, 37, 0, 0, 7); c.stroke(); c.beginPath(); c.ellipse(0, k * 44, 44, 26, 0, 0, 7); c.stroke() }
  for (const [k, n] of ['6', '3'].entries()) { say(c, n, -12, k * 22 - 8, 10, INK, 'center'); say(c, n, 12, k * 22 - 8, 10, INK, 'center') }
  c.restore()
  c.strokeStyle = GREEN
  c.lineWidth = 2
  line(c, 40, 240, 48, 240, 52, 235, 56, 240, 64, 240)
  box(c, 406, 32, 100, 34, 'rgba(90, 120, 200, .35)', INK)
  say(c, s.phase === 'docking' || s.phase === 'reentry' ? 'STEER' : read('main-key').toUpperCase(), 456, 54, 14, INK, 'center', 90)
  const alert = s.broken > 0 ? 'ROCKET FAILURE' : s.stress > 0.7 ? 'HULL STRESS' : ''
  if (alert) box(c, 406, 96, 100, 28, 'rgba(255, 90, 74, .3)', RED)
  say(c, alert || 'None', alert ? 456 : 408, alert ? 115 : 107, 13, INK, alert ? 'center' : 'left', 92)
  if (live) {
    const { gap, off: height } = fromDepot(s), port = portOf(s)
    const level = s.docked > 0 || Math.abs(height) <= port.wide
    c.strokeStyle = level ? GREEN : INK
    c.lineWidth = 1.5
    for (const k of [-1, 1]) {
      line(c, X + k * 16, Y, X + k * 56, Y)
      line(c, X, Y + k * 16, X, Y + k * 62)
      for (const d of [28, 42, 56]) { line(c, X + k * d, Y - 4, X + k * d, Y + 4); line(c, X - 4, Y + k * d, X + 4, Y + k * d) }
    }
    const facts: [string, string, boolean][] = [
      ['RANGE', s.docked > 0 ? 'Docked' : `${Math.max(0, gap).toFixed(gap < 10 ? 1 : 0)} m`, s.docked > 0],
      [read('sink-label').toUpperCase(), `${read('sink')} m/s`, s.docked > 0 || (gap < 40 && closing(s).toward <= port.speed)],
      ['HEIGHT', level ? 'Level' : `${Math.abs(height).toFixed(0)} m ${height < 0 ? 'low' : 'high'}`, level],
    ]
    facts.forEach(([name, value, good], k) => {
      box(c, 406, 134 + k * 52, 100, 48, 'rgba(70, 95, 160, .25)', LINE)
      say(c, name, 413, 149 + k * 52, 10, DIM)
      say(c, value, 413, 173 + k * 52, 22, good ? GREEN : INK, 'left', 88)
    })
  } else say(c, s.phaseTime < 100 ? `${Math.floor(s.phaseTime)}s` : `${Math.floor(s.phaseTime / 60)}:${String(Math.floor(s.phaseTime % 60)).padStart(2, '0')}`, 456, 242, 24, INK, 'center')

  flightPlan(c, s, read)

  // Right: engines, tanks and hull, and the height
  c.save()
  c.translate(W * 2, 0)
  say(c, 'Vehicle systems', 46, 23, 17, INK, 'left', 130)
  say(c, read('clock'), 262, 23, 17, INK, 'center', 150)
  const bars: [string, string, number, string][] = [
    ['THRUST', read('throttle'), s.result ? 0 : s.power, INK],
    ['PROPELLANT', read('fuel'), s.prop / VEHICLES[s.id].prop, GREEN],
    ['HULL STRESS', `${Math.round(Math.min(1, s.stress) * 100)}%`, s.stress, s.stress > 0.7 ? RED : AMBER],
  ]
  bars.forEach(([name, value, share, color], k) => {
    const y = 64 + k * 48
    say(c, name, 46, y, 12, DIM)
    say(c, value, 236, y + 1, 21, INK, 'right', 100)
    box(c, 46, y + 9, 190, 8, DARK)
    if (share > 0.005) box(c, 46, y + 9, 190 * Math.min(1, share), 8, color)
  })
  ;([['TRUNK', s.trunk || s.id !== 'dragon'], ['NOSE OPEN', s.door > 0.5], ['CHUTES', s.chutes > 0]] as const).forEach(([name, on], k) => {
    const y = 198 + k * 31
    box(c, 46, y, 190, 25, on ? 'rgba(166, 240, 90, .16)' : DARK, on ? GREEN : LINE)
    say(c, name, 56, y + 17, 13, on ? INK : DIM)
    say(c, on ? 'YES' : 'NO', 226, y + 17, 13, on ? GREEN : DIM, 'right')
  })
  const { r, orbit } = GLOBE
  const along = s.id !== 'dragon' || s.escaped ? Math.min(0, s.x / 1.235e6 - 1) : s.phase === 'docking' || s.phase === 'retro' ? 0 : 1 - Math.min(1, Math.max(0, VEHICLES.dragon.target.x - s.x) / 4.24e5)
  const way = along * 13 * deg, high = orbit * Math.sqrt(Math.max(0, Math.min(1, s.y / 420_000))) // drawn taller near the ground, to see the start and the landing
  const spot = (h: number) => [GLOBE.x + Math.sin(way) * (r + h), GLOBE.y - Math.cos(way) * (r + h)]
  c.strokeStyle = 'rgba(255, 255, 255, .55)'
  c.lineWidth = 1.2
  c.setLineDash([4, 4])
  line(c, ...spot(0), ...spot(high))
  c.setLineDash([])
  const [mx, my] = spot(high)
  disc(c, mx, my, 9, 'rgba(255, 255, 255, .35)')
  disc(c, mx, my, 5, INK)
  say(c, 'STATION 420 km', MAP.x + 8, 62, 11, DIM)
  say(c, `${read('altitude')} ${read('altitude-unit')}`, GLOBE.x, 276, 20, INK, 'center')
  c.restore()
}

/** Middle: the numbers, the flight plan and the map. */
function flightPlan(c: Pen, s: State, read: (id: string) => string) {
  c.save()
  c.translate(W, 0)
  say(c, phaseName(s), 46, 23, 17, INK, 'left', 130)
  say(c, read('clock'), 262, 23, 17, INK, 'center', 150)
  for (const [k, [name, value]] of [['THRUST', read('throttle')], ['FUEL', read('fuel')], ['G', load.toFixed(1)]].entries()) {
    say(c, name, 376 + k * 52, 12, 8, DIM, 'center')
    say(c, value, 376 + k * 52, 27, 13, INK, 'center', 48)
  }
  const target = $('target-box'), aimed = target.style.visibility !== 'hidden' || target.classList.contains('count')
  const rows = [['SPEED', `${read('speed')} km/h`], ['ALTITUDE', `${read('altitude')} ${read('altitude-unit')}`], [read('sink-label').toUpperCase(), `${read('sink')} m/s`]]
  for (const [k, [name, value]] of rows.entries()) {
    say(c, name, 46, 62 + k * 28, 11, DIM)
    say(c, value, 236, 63 + k * 28, 21, INK, 'right', 124)
  }
  if (aimed) {
    say(c, read('target-label').toUpperCase(), 46, 142, 11, DIM)
    say(c, read('miss'), 236, 158, 15, $('miss').classList.contains('good') ? GREEN : INK, 'right', 190)
  }
  c.strokeStyle = LINE
  c.lineWidth = 1
  line(c, 46, 168, 236, 168)
  const plan = phasesOf(s), at = plan.indexOf(phaseName(s)), first = Math.max(0, Math.min(at - 1, plan.length - 5))
  plan.slice(first, first + 5).forEach((name, k) => {
    const n = first + k, y = 186 + k * 22
    if (n === at) box(c, 42, y - 14, 198, 20, 'rgba(98, 184, 255, .28)')
    c.strokeStyle = n < at ? GREEN : DIM
    c.lineWidth = 2
    if (n < at) line(c, 49, y - 4, 53, y, 60, y - 9)
    else ring(c, 54, y - 4, 4)
    say(c, name, 70, y, 14, n > at ? DIM : INK, 'left', 165)
  })
  if (plan.length < 3) { // room for the hint
    let text = '', y = 192 + plan.length * 22
    for (const word of read('cue').split(' ')) {
      if (c.measureText(`${text} ${word}`).width > 186) { say(c, text, 46, y, 14, DIM); text = ''; y += 19 }
      text = text ? `${text} ${word}` : word
    }
    say(c, text, 46, y, 14, DIM)
  }
  c.save()
  c.beginPath(); c.rect(MAP.x, MAP.y, MAP.w, MAP.h); c.clip()
  const { u, from, to, node } = track(s)
  c.strokeStyle = '#4f9bff'
  c.lineWidth = 4
  c.lineJoin = 'round'
  c.beginPath()
  for (let a = from, last = 999; a <= to; a += 3) {
    const [lon, lat] = below(a, node), [x, y] = mapAt(lon, lat)
    if (Math.abs(lon - last) > 180) c.moveTo(x, y)
    else c.lineTo(x, y)
    last = lon
  }
  c.stroke()
  const [px, py] = mapAt(...(below(u, node) as [number, number]))
  disc(c, px, py, 9, 'rgba(255, 255, 255, .35)')
  disc(c, px, py, 5, INK)
  c.restore()
  c.restore()
}
