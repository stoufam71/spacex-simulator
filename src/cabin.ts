// The inside of Crew Dragon: four astronauts lying back in their seats, and the three touchscreens above them.
// It is a scene of its own, drawn over the view outside, with holes for the windows. Axes as in capsule.ts: +y to the nose, the hatch at +z.
import * as THREE from 'three'
import { both, buildAstronaut, limb, paint, put, slab, v, visor } from './crew.ts'
import { guide } from './guidance.ts'
import { $ } from './hud.ts'
import { tube } from './rockets.ts'
import { airAt, type State } from './sim.ts'
import { deg, VEHICLES } from './vehicles.ts'

const FLOOR = 0.3, TOP = 3.2, WIDE = 1.74, NARROW = 1.08 // the wall is a cone
const WINDOWS = [-27, 27], WINDOW_UP = 1.72 // degrees from the hatch. Lower than on the outside, so the screens don't cover them
const PANE = 0.215 // the windows are round on the inside
const SEATS = [-0.93, -0.31, 0.31, 0.93]
const RECLINE = 45 * deg
const W = 512, H = 340 // one screen, in pixels
const radius = (y: number) => WIDE + ((NARROW - WIDE) * (y - FLOOR)) / (TOP - FLOOR)

/** The wall's paint, unrolled, and see-through where the windows are. */
function wallPaint() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 1024
  const c = canvas.getContext('2d')!
  const row = (y: number) => 1024 * (1 - (y - FLOOR) / (TOP - FLOOR))
  c.fillStyle = '#e4e4e1'
  c.fillRect(0, 0, 2048, 1024)
  c.fillStyle = '#3b3e43' // dark under the seats and overhead, behind the screens
  c.fillRect(0, row(0.62), 2048, 1024)
  c.fillRect(0, 0, 2048, row(2.72))
  const wide = 2048 / (2 * Math.PI * radius(WINDOW_UP)), tall = 1024 / (TOP - FLOOR) // pixels in a metre
  c.strokeStyle = '#bdbeba'
  c.lineWidth = 2
  for (const a of [60, 120, 180, 240, 300]) { c.beginPath(); c.moveTo((a / 360) * 2048, row(2.72)); c.lineTo((a / 360) * 2048, row(0.62)); c.stroke() }
  c.beginPath(); c.moveTo(0, row(1.05)); c.lineTo(2048, row(1.05)); c.stroke()
  c.strokeStyle = '#8d8f8e'
  c.lineWidth = 5
  for (const x of [0, 2048]) { c.beginPath(); c.roundRect(x - 0.31 * wide, row(2.1), 0.62 * wide, 0.85 * tall, 0.12 * tall); c.stroke() } // the side hatch, across the seam
  for (const a of WINDOWS) {
    const x = (((a + 360) % 360) / 360) * 2048
    const disc = (r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.ellipse(x, row(WINDOW_UP), r * wide, r * tall, 0, 0, 7); c.fill() }
    disc(PANE + 0.075, '#c9cac6')
    disc(PANE + 0.066, '#f4f4f1')
    disc(PANE + 0.02, '#1b1d20')
    c.globalCompositeOperation = 'destination-out'
    disc(PANE, '#000')
    c.globalCompositeOperation = 'source-over'
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.anisotropy = 8
  return map
}

export function buildCabin(reflections: THREE.Texture | null) {
  const scene = new THREE.Scene()
  scene.environment = reflections
  scene.environmentIntensity = 0.22
  const white = paint(0xe9ebee, 0.62), grey = paint(0x2a2e34, 0.7), shell = paint(0x0d0e10, 0.5, 0.1), trim = paint(0x9aa1a9, 0.4, 0.6)
  // Walls, floor, and the hatch to the station overhead
  put(scene, [new THREE.CylinderGeometry(NARROW, WIDE, TOP - FLOOR, 96, 1, true).translate(0, (TOP + FLOOR) / 2, 0)], new THREE.MeshStandardMaterial({ map: wallPaint(), alphaTest: 0.5, roughness: 0.75, side: THREE.BackSide }))
  const slope = Math.atan((WIDE - NARROW) / (TOP - FLOOR)), out = radius(WINDOW_UP)
  const frame = (r: number, tube: number) => WINDOWS.map((a) => {
    const ring = new THREE.TorusGeometry(r, tube, 10, 64), at = ring.getAttribute('position')
    for (let i = 0; i < at.count; i++) at.setZ(i, at.getZ(i) - at.getX(i) ** 2 / (2 * out)) // follows the curve of the wall
    return ring.rotateX(-slope).translate(0, WINDOW_UP, out - 0.004).rotateY(a * deg)
  })
  put(scene, frame(PANE + 0.006, 0.016), shell)
  put(scene, frame(PANE + 0.072, 0.012), white)
  put(scene, [new THREE.CircleGeometry(WIDE, 48).rotateX(-Math.PI / 2).translate(0, FLOOR, 0)], grey)
  put(scene, [new THREE.CircleGeometry(NARROW, 48).rotateX(Math.PI / 2).translate(0, TOP, 0)], white)
  put(scene, [new THREE.TorusGeometry(0.5, 0.05, 10, 48).rotateX(Math.PI / 2).translate(0, TOP - 0.02, 0), tube(0.42, 0.06).translate(0, TOP - 0.03, 0)], trim)
  put(scene, [new THREE.TorusGeometry(NARROW - 0.04, 0.018, 8, 72).rotateX(Math.PI / 2).translate(0, TOP - 0.1, 0)], new THREE.MeshBasicMaterial({ color: 0xfff0d8 })) // a strip of warm light

  // The crew's own axes: y toward their heads, z the way they face
  const crew = new THREE.Group()
  crew.position.set(0, 0.8, 0.2)
  crew.rotation.x = -RECLINE
  scene.add(crew)
  const heads: THREE.Object3D[] = [], arms: THREE.Object3D[] = []
  for (const x of SEATS) {
    const seat = new THREE.Group()
    seat.position.x = x
    crew.add(seat)
    const { head, arms: pair } = buildAstronaut(seat)
    heads.push(head)
    arms.push(pair)
  }

  // Three screens in one black console, the outer ones turned in. Under them two rows of buttons behind clear covers, and the escape handle
  const canvas = document.createElement('canvas')
  canvas.width = W * 3
  canvas.height = H
  const c = canvas.getContext('2d')!
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.generateMipmaps = false
  map.minFilter = THREE.LinearFilter
  const panel = new THREE.Group()
  panel.position.set(0, 0.76, 0.9)
  panel.rotation.x = 0.1
  panel.scale.setScalar(1.2)
  crew.add(panel)
  const lit = new THREE.MeshBasicMaterial({ map })
  for (const k of [-1, 0, 1]) {
    const screen = new THREE.Group()
    screen.position.set(k * 0.425, 0, k ? -0.035 : 0)
    screen.rotation.y = Math.PI + k * 0.17 // toward the crew
    put(screen, [slab(0.452, 0.325, 0.04, 0.012).translate(0, 0, -0.024)], shell)
    const face = new THREE.PlaneGeometry(0.405, 0.269)
    const uv = face.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + 1 - k) / 3) // seen from the seats, +x is on the left
    put(screen, [face], lit)
    panel.add(screen)
  }
  const print = labels()
  const shelf = new THREE.Group() // leans back, to face the crew
  shelf.position.set(0, -0.218, 0.005)
  shelf.rotation.set(-0.3, Math.PI, 0)
  panel.add(shelf)
  put(shelf, [slab(1.16, 0.115, 0.05, 0.012).translate(0, 0, -0.028)], shell)
  put(shelf, [new THREE.PlaneGeometry(1.12, 0.1)], new THREE.MeshStandardMaterial({ map: print, emissiveMap: print, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.5 })).position.z = 0.0005
  put(shelf, Array.from({ length: 38 }, (_, i) => slab(0.03, 0.02, 0.01, 0.003).translate(...buttonAt(i), 0.005)), paint(0x50565e, 0.5))
  put(shelf, both((k) => [new THREE.BoxGeometry(0.47, 0.088, 0.003).translate(k * 0.305, 0.002, 0.018)]), new THREE.MeshStandardMaterial({ color: 0xdfe8f2, roughness: 0.08, transparent: true, opacity: 0.1, depthWrite: false })) // the covers
  put(panel, both((k) => [slab(0.09, 0.02, 0.8, 0.008).rotateX(-0.12).translate(k * 0.3, 0.2, 0.42)]), shell) // held from the ceiling
  put(panel, [limb(v(0, -0.25, 0.01), v(0, -0.315, -0.035), 0.013), limb(v(-0.06, -0.32, -0.038), v(0.06, -0.32, -0.038), 0.0145)], paint(0x1c1e21, 0.5)) // pull to escape
  put(panel, both((k) => [limb(v(k * 0.045, -0.32, -0.038), v(k * 0.052, -0.32, -0.038), 0.0152)]), paint(0xc4281f, 0.5))

  scene.add(new THREE.HemisphereLight(0xe6eefc, 0x6b6660, 1.1))
  const lamp = new THREE.PointLight(0xeaf2ff, 2.6, 0, 2)
  lamp.position.set(0, 2.9, -0.35)
  const glow = new THREE.PointLight(0x7fb4ff, 0.35, 0, 2) // from the screens, onto the visors
  glow.position.set(0, 1.6, 0.05)
  const panes = WINDOWS.map((a) => {
    const light = new THREE.PointLight(0xffffff, 0, 0, 2)
    const r = radius(WINDOW_UP) - 0.15
    light.position.set(Math.sin(a * deg) * r, WINDOW_UP, Math.cos(a * deg) * r)
    return light
  })
  scene.add(lamp, glow, ...panes)

  let drawn = -1
  let drift = 0 // 0 to 1: how weightless the arms are
  return {
    scene,
    /** The visors show the cabin around them: the screens and the daylight in the windows, without the crew. */
    reflect(renderer: THREE.WebGLRenderer) {
      const maker = new THREE.PMREMGenerator(renderer)
      const show = (on: boolean) => { for (const head of heads) head.parent!.visible = on }
      show(false)
      scene.background = new THREE.Color(3, 3.4, 4)
      visor.envMap = maker.fromScene(scene, 0.015, 0.05, 10, { size: 256, position: v(0, 1.45, -0.2) }).texture
      scene.background = null
      show(true)
      maker.dispose()
    },
    /** `fire` is the glow of re-entry outside the windows, 0 to 1. */
    update(s: State, dt: number, time: number, fire: number) {
      heads.forEach((head, i) => head.rotation.set(0.05 + 0.04 * Math.sin(time * 0.5 + i * 2), 0.22 * Math.sin(time * 0.31 + i * 1.7) * Math.sin(time * 0.13 + i), 0))
      drift += ((s.power < 0.05 && airAt(s) < 1e-6 && !s.result ? 1 : 0) - drift) * (1 - Math.exp(-dt * 0.8))
      arms.forEach((arm, i) => (arm.rotation.x = -drift * (0.32 + 0.08 * Math.sin(time * 0.6 + i * 1.9))))
      for (const pane of panes) {
        pane.color.setRGB(1, 1 - 0.55 * fire, 1 - 0.85 * fire)
        pane.intensity = 0.5 + 4 * fire * (0.85 + 0.15 * Math.sin(time * 31))
      }
      if (Math.abs(time - drawn) < 0.1) return
      drawn = time
      drawScreens(c, s)
      map.needsUpdate = true
    },
  }
}

/** Two rows of 19, in metres from the middle of the shelf. */
const buttonAt = (i: number): [number, number] => [((i % 19) - 9) * 0.057, i < 19 ? 0.014 : -0.026]

/** What is written over the buttons, with small lights. */
function labels() {
  const canvas = document.createElement('canvas')
  canvas.width = 2240
  canvas.height = 200
  const c = canvas.getContext('2d')!
  c.fillStyle = '#0c0d0f'
  c.fillRect(0, 0, 2240, 200)
  c.font = '600 15px Bahnschrift, "Segoe UI", sans-serif'
  c.textAlign = 'center'
  const names = ['FIRE', 'VENT', 'O2', 'CABIN', 'SUITS', 'POWER A', 'POWER B', 'EXECUTE', 'CANCEL', '', 'BREAKOUT', 'DEORBIT', 'TRUNK', 'NOSE', 'DROGUES', 'MAINS', 'CUT', 'RADIO', 'LIGHTS']
  for (let i = 0; i < 38; i++) {
    const [x, y] = buttonAt(i), px = 1120 + x * 2000, py = 100 - y * 2000
    c.fillStyle = '#c9ced6'
    c.fillText(i < 19 ? names[i] : '', px, py - 26)
    c.fillStyle = i % 5 === 1 ? '#4da3ff' : '#39404a'
    c.fillRect(px - 14, py + 23, 28, 4)
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return map
}

const DIM = '#a9b6ea', INK = '#ffffff', GREEN = '#6ff0b0', AMBER = '#ffb347', LINE = 'rgba(190, 205, 255, .35)'

/** The same numbers as the flight display, drawn like Dragon's own screens: thin white lines on deep blue. */
function drawScreens(c: CanvasRenderingContext2D, s: State) {
  const read = (id: string) => $(id).textContent ?? ''
  const say = (text: string, x: number, y: number, size: number, color = INK, align: CanvasTextAlign = 'left', most = 470) => {
    c.font = `${size > 40 ? 300 : 500} ${size}px "DIN Alternate", Bahnschrift, "Roboto Condensed", "Segoe UI", sans-serif`
    c.textAlign = align
    c.fillStyle = color
    c.fillText(text, x, y, most)
  }
  const line = (...points: number[]) => { c.beginPath(); for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]); c.stroke() }
  const ring = (x: number, y: number, r: number, from = 0, to = 7) => { c.beginPath(); c.arc(x, y, r, from, to); c.stroke() }
  c.textBaseline = 'alphabetic'
  for (let i = 0; i < 3; i++) {
    c.save()
    c.translate(W * i, 0)
    c.beginPath(); c.rect(0, 0, W, H); c.clip()
    const sky = c.createRadialGradient(W * 0.6, H * 0.35, 20, W / 2, H / 2, 380)
    sky.addColorStop(0, '#2c3ba6')
    sky.addColorStop(0.55, '#141c68')
    sky.addColorStop(1, '#070a34')
    c.fillStyle = sky
    c.fillRect(0, 0, W, H)
    // The bar at the bottom, with a symbol for every page
    c.strokeStyle = LINE
    c.lineWidth = 1.5
    line(0, H - 34, W * 0.3, H - 34, W * 0.33, H - 40, W * 0.67, H - 40, W * 0.7, H - 34, W, H - 34)
    for (let k = 0; k < 5; k++) { c.strokeStyle = k === i ? INK : LINE; ring(W / 2 + (k - 2) * 34, H - 19, 8); if (k === i) line(W / 2 + (k - 2) * 34 - 10, H - 4, W / 2 + (k - 2) * 34 + 10, H - 4) }
    c.restore()
  }

  // Left: which way the capsule points, and which way it should
  say('ATTITUDE', 20, 34, 20, DIM)
  say(read('tilt'), 20, 80, 44)
  say('TILT', 20, 104, 18, DIM)
  c.save()
  c.translate(W / 2 + 40, 152)
  c.save()
  c.beginPath(); c.arc(0, 0, 100, 0, 7); c.clip()
  c.rotate(-s.tilt)
  c.fillStyle = 'rgba(120, 170, 255, .38)'; c.fillRect(-110, -110, 220, 110)
  c.fillStyle = 'rgba(4, 6, 30, .6)'; c.fillRect(-110, 0, 220, 110)
  c.strokeStyle = INK
  c.lineWidth = 2
  line(-110, 0, 110, 0)
  c.lineWidth = 1.5
  for (const y of [-66, -33, 33, 66]) line(-24, y, 24, y)
  c.restore()
  c.strokeStyle = LINE
  c.lineWidth = 2
  ring(0, 0, 101)
  ring(0, 0, 128, -2.7, -0.44)
  for (let a = 0; a < 360; a += 10) { c.save(); c.rotate(a * deg); line(0, -106, 0, a % 30 ? -112 : -120); c.restore() }
  c.save()
  c.rotate(guide(s).tilt - s.tilt)
  c.fillStyle = GREEN
  c.beginPath(); c.moveTo(0, -98); c.lineTo(-10, -78); c.lineTo(10, -78); c.fill()
  c.restore()
  c.strokeStyle = AMBER
  c.lineWidth = 4
  line(-50, 0, -18, 0, 0, 14, 18, 0, 50, 0)
  c.restore()

  // Middle: the flight
  c.save()
  c.translate(W, 0)
  c.strokeStyle = LINE
  c.lineWidth = 2
  ring(W / 2, H + 560, 640, -2.2, -0.9) // the Earth's edge
  say(read('phase').toUpperCase(), 20, 38, 26, INK, 'left', 290)
  say(read('clock'), W - 20, 38, 26, INK, 'right', 170)
  c.lineWidth = 1.5
  line(20, 54, W - 20, 54)
  say('SPEED', 20, 88, 18, DIM)
  say(read('speed'), 20, 146, 62, INK, 'left', 215)
  say('km/h', 20, 172, 20, DIM)
  say('ALTITUDE', 270, 88, 18, DIM)
  say(read('altitude'), 270, 146, 62, INK, 'left', 215)
  say(read('altitude-unit'), 270, 172, 20, DIM)
  line(20, 190, W - 20, 190)
  say(read('sink-label').toUpperCase(), 20, 224, 18, DIM)
  say(`${read('sink')} m/s`, W - 20, 224, 28, INK, 'right')
  if ($('target-box').style.visibility !== 'hidden' || $('target-box').classList.contains('count')) {
    say(read('target-label').toUpperCase(), 20, 268, 18, DIM, 'left', 180)
    say(read('miss'), W - 20, 268, 28, $('miss').classList.contains('good') ? GREEN : INK, 'right', 275)
  }
  c.restore()

  // Right: engines, tanks and hull
  c.save()
  c.translate(W * 2, 0)
  say('SYSTEMS', 20, 34, 20, DIM)
  const dials: [string, string, number, string][] = [
    ['THRUST', read('throttle'), s.result ? 0 : s.power, INK],
    ['PROPELLANT', read('fuel'), s.prop / VEHICLES[s.id].prop, GREEN],
    ['HULL STRESS', `${Math.round(Math.min(1, s.stress) * 100)}%`, s.stress, s.stress > 0.7 ? '#ff5a4a' : AMBER],
  ]
  dials.forEach(([name, value, share, color], i) => {
    const x = 90 + i * 166, from = 0.75 * Math.PI
    c.lineWidth = 9
    c.strokeStyle = 'rgba(190, 205, 255, .18)'; ring(x, 120, 60, from, from + 1.5 * Math.PI)
    c.strokeStyle = color
    if (share > 0.005) ring(x, 120, 60, from, from + 1.5 * Math.PI * Math.min(1, share))
    say(value, x, 131, 32, INK, 'center', 96)
    say(name, x, 196, 18, DIM, 'center', 150)
  })
  ;[['TRUNK', s.trunk || s.id !== 'dragon'], ['NOSE OPEN', s.door > 0.5], ['CHUTES', s.chutes > 0]].forEach(([name, on], i) => {
    c.strokeStyle = on ? GREEN : LINE
    c.lineWidth = 2
    c.strokeRect(20 + i * 162, 226, 148, 42)
    if (on) { c.fillStyle = 'rgba(111, 240, 176, .18)'; c.fillRect(20 + i * 162, 226, 148, 42) }
    say(name as string, 94 + i * 162, 254, 20, on ? GREEN : DIM, 'center', 136)
  })
  c.restore()
}
