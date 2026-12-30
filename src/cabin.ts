// The inside of Crew Dragon: four astronauts lying back in their seats, and the three touchscreens above them.
// It is a scene of its own, drawn over the view outside, with holes for the windows. Axes as in capsule.ts: +y to the nose, the hatch at +z.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { guide } from './guidance.ts'
import { $ } from './hud.ts'
import { tube } from './rockets.ts'
import { airAt, type State } from './sim.ts'
import { deg, VEHICLES } from './vehicles.ts'

const FLOOR = 0.3, TOP = 3.2, WIDE = 1.74, NARROW = 1.08 // the wall is a cone
const WINDOWS = [-27, 27], WINDOW_UP = 1.72 // degrees from the hatch. Lower than on the outside, so the screens don't cover them
const SEATS = [-0.93, -0.31, 0.31, 0.93]
const RECLINE = 45 * deg
const W = 512, H = 340 // one screen, in pixels
const radius = (y: number) => WIDE + ((NARROW - WIDE) * (y - FLOOR)) / (TOP - FLOOR)

const paint = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
/** A rounded bar between two points. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const way = b.clone().sub(a)
  return new THREE.CapsuleGeometry(r, way.length(), 6, 16)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), way.clone().normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
}
const slab = (w: number, h: number, d: number, r = 0.03) => new RoundedBoxGeometry(w, h, d, 3, r)
const both = (part: (side: number) => THREE.BufferGeometry[]) => [-1, 1].flatMap(part)

/** The wall's paint, unrolled, and see-through where the windows are. */
function wallPaint() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 1024
  const c = canvas.getContext('2d')!
  const row = (y: number) => 1024 * (1 - (y - FLOOR) / (TOP - FLOOR))
  c.fillStyle = '#d9dcdf'
  c.fillRect(0, 0, 2048, 1024)
  c.fillStyle = '#50565d' // dark below the seats
  c.fillRect(0, row(1), 2048, 1024)
  c.strokeStyle = '#a4a9af'
  c.lineWidth = 3
  for (let a = 15; a < 360; a += 30) c.strokeRect((a / 360) * 2048, -9, 2048 / 12, row(1) + 9)
  for (const y of [1.55, 2.6]) { c.beginPath(); c.moveTo(0, row(y)); c.lineTo(2048, row(y)); c.stroke() }
  const wide = 2048 / (2 * Math.PI * radius(WINDOW_UP)), tall = 1024 / (TOP - FLOOR) // pixels in a metre
  c.strokeStyle = '#6d747c'
  c.lineWidth = 7
  for (const x of [0, 2048]) { c.beginPath(); c.roundRect(x - 0.31 * wide, row(2.1), 0.62 * wide, 0.85 * tall, 0.12 * tall); c.stroke() } // the side hatch, across the seam
  for (const a of WINDOWS) {
    const x = (((a + 360) % 360) / 360) * 2048
    const hole = (w: number, h: number) => { c.beginPath(); c.roundRect(x - w * wide, row(WINDOW_UP) - h * tall, 2 * w * wide, 2 * h * tall, 0.15 * tall); c.fill() }
    c.fillStyle = '#23272c'
    hole(0.27, 0.35)
    c.globalCompositeOperation = 'destination-out'
    hole(0.21, 0.29)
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
  const white = paint(0xe9ebee, 0.62), grey = paint(0x2a2e34, 0.7), shell = paint(0x17191d, 0.45, 0.2), trim = paint(0x9aa1a9, 0.4, 0.6), glass = paint(0x050709, 0.06, 0.3)
  const put = (parent: THREE.Object3D, parts: THREE.BufferGeometry[], material: THREE.Material) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p)), material) // rounded boxes have no index
    parent.add(mesh)
    return mesh
  }

  // Walls, floor, and the hatch to the station overhead
  put(scene, [new THREE.CylinderGeometry(NARROW, WIDE, TOP - FLOOR, 96, 1, true).translate(0, (TOP + FLOOR) / 2, 0)], new THREE.MeshStandardMaterial({ map: wallPaint(), alphaTest: 0.5, roughness: 0.75, side: THREE.BackSide }))
  put(scene, [new THREE.CircleGeometry(WIDE, 48).rotateX(-Math.PI / 2).translate(0, FLOOR, 0)], grey)
  put(scene, [new THREE.CircleGeometry(NARROW, 48).rotateX(Math.PI / 2).translate(0, TOP, 0)], white)
  put(scene, [new THREE.TorusGeometry(0.5, 0.05, 10, 48).rotateX(Math.PI / 2).translate(0, TOP - 0.02, 0), tube(0.42, 0.06).translate(0, TOP - 0.03, 0)], trim)
  put(scene, [new THREE.TorusGeometry(NARROW - 0.04, 0.018, 8, 72).rotateX(Math.PI / 2).translate(0, TOP - 0.1, 0)], new THREE.MeshBasicMaterial({ color: 0xcfe4ff })) // a strip of light

  // The crew's own axes: y toward their heads, z the way they face
  const crew = new THREE.Group()
  crew.position.set(0, 0.8, 0.2)
  crew.rotation.x = -RECLINE
  scene.add(crew)
  const heads: THREE.Group[] = [], arms: THREE.Group[] = []
  for (const x of SEATS) {
    const seat = new THREE.Group()
    seat.position.x = x
    crew.add(seat)
    put(seat, [slab(0.5, 0.78, 0.09).translate(0, 0.32, -0.2), slab(0.34, 0.3, 0.1).translate(0, 0.8, -0.2), slab(0.5, 0.09, 0.5).rotateX(-0.36).translate(0, -0.06, 0.12), slab(0.44, 0.44, 0.07).rotateX(0.75).translate(0, -0.05, 0.56),
      ...both((k) => [slab(0.05, 0.6, 0.18).translate(k * 0.25, 0.3, -0.14), slab(0.05, 0.24, 0.2).translate(k * 0.18, 0.8, -0.12)])], shell)
    put(seat, both((k) => [limb(v(k * 0.27, -0.06, -0.22), v(k * 0.27, 0.68, -0.22), 0.014), limb(v(k * 0.27, -0.06, -0.22), v(k * 0.27, 0.12, 0.34), 0.014)]), trim)
    // White suit, dark along the sides
    put(seat, [limb(v(0, 0.12, 0), v(0, 0.4, 0), 0.165).scale(1.12, 1, 0.82), limb(v(-0.13, 0.46, 0), v(0.13, 0.46, 0), 0.085),
      ...both((k) => [limb(v(k * 0.1, 0.04, 0.04), v(k * 0.13, 0.2, 0.44), 0.082), limb(v(k * 0.13, 0.2, 0.44), v(k * 0.13, -0.1, 0.66), 0.066)])], white)
    put(seat, [new THREE.TorusGeometry(0.105, 0.022, 10, 32).rotateX(Math.PI / 2).translate(0, 0.565, 0.01), slab(0.045, 0.3, 0.02, 0.008).translate(0, 0.3, 0.13),
      ...both((k) => [limb(v(k * 0.155, 0.1, 0.01), v(k * 0.165, 0.38, 0.01), 0.045), limb(v(k * 0.1, 0.42, 0.1), v(k * 0.07, 0.14, 0.13), 0.012), limb(v(k * 0.155, 0.08, 0.08), v(k * 0.185, 0.2, 0.42), 0.034), slab(0.11, 0.1, 0.25).rotateX(0.5).translate(k * 0.13, -0.15, 0.73)])], grey)
    const head = new THREE.Group()
    head.position.set(0, 0.7, 0.01)
    put(head, [new THREE.SphereGeometry(0.15, 32, 24).scale(0.95, 1.08, 1.06)], white)
    put(head, [new THREE.SphereGeometry(0.153, 32, 20, 0, Math.PI, 0.95, 1.05).scale(0.95, 1.08, 1.08)], glass)
    seat.add(head)
    heads.push(head)
    const reach = new THREE.Group() // turns at the shoulders
    reach.position.set(0, 0.46, 0)
    put(reach, both((k) => [limb(v(k * 0.2, 0, 0), v(k * 0.25, -0.22, 0.1), 0.06), limb(v(k * 0.25, -0.22, 0.1), v(k * 0.16, -0.2, 0.34), 0.05)]), white)
    put(reach, both((k) => [limb(v(k * 0.163, -0.2, 0.33), v(k * 0.14, -0.2, 0.42), 0.054), limb(v(k * 0.255, 0.01, -0.01), v(k * 0.3, -0.2, 0.09), 0.025)]), grey)
    seat.add(reach)
    arms.push(reach)
  }

  // Three screens side by side, the outer ones turned in, with the row of buttons and the escape handle under them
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
    put(screen, [slab(0.43, 0.3, 0.035, 0.015).translate(0, 0, -0.02)], shell)
    const face = new THREE.PlaneGeometry(0.405, 0.269)
    const uv = face.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + 1 - k) / 3) // seen from the seats, +x is on the left
    put(screen, [face], lit)
    panel.add(screen)
  }
  put(panel, [slab(1.0, 0.075, 0.07, 0.015).translate(0, -0.2, 0.01), ...both((k) => [limb(v(k * 0.3, 0.1, 0.05), v(k * 0.42, 0.2, 0.75), 0.022)])], shell)
  put(panel, Array.from({ length: 14 }, (_, i) => i - 6.5).filter((i) => Math.abs(i) > 1).map((i) => slab(0.04, 0.032, 0.012, 0.005).translate(i * 0.066, -0.2, -0.03)), trim)
  put(panel, [limb(v(-0.05, -0.215, -0.07), v(0.05, -0.215, -0.07), 0.014), limb(v(0, -0.21, -0.02), v(0, -0.215, -0.07), 0.01)], paint(0xb3261e, 0.5))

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

const BLUE = '#59b7ff', DIM = '#8593a3', INK = '#f2f6fa', GREEN = '#5fd38a', AMBER = '#ffb347'

/** The same numbers as the flight display, on the capsule's own screens. */
function drawScreens(c: CanvasRenderingContext2D, s: State) {
  const read = (id: string) => $(id).textContent ?? ''
  const say = (text: string, x: number, y: number, size: number, color = INK, align: CanvasTextAlign = 'left', most = 470) => {
    c.font = `600 ${size}px Bahnschrift, "DIN Alternate", "Roboto Condensed", "Segoe UI", sans-serif`
    c.textAlign = align
    c.fillStyle = color
    c.fillText(text, x, y, most)
  }
  c.fillStyle = '#070c13'
  c.fillRect(0, 0, W * 3, H)
  c.textBaseline = 'alphabetic'

  // Left: which way the capsule points, and which way it should
  say('Attitude', 22, 38, 24, DIM)
  say(`${read('tilt')} tilt`, W - 22, 38, 24, INK, 'right')
  c.save()
  c.translate(W / 2, 192)
  c.beginPath(); c.arc(0, 0, 122, 0, 7); c.clip()
  c.save()
  c.rotate(-s.tilt)
  c.fillStyle = '#1c5c94'; c.fillRect(-130, -130, 260, 130)
  c.fillStyle = '#5a4a38'; c.fillRect(-130, 0, 260, 130)
  c.fillStyle = INK; c.fillRect(-130, -1.5, 260, 3)
  for (const y of [-80, -40, 40, 80]) c.fillRect(-28, y - 1, 56, 2)
  c.restore()
  c.rotate(guide(s).tilt - s.tilt)
  c.fillStyle = GREEN
  c.beginPath(); c.moveTo(0, -84); c.lineTo(-13, -112); c.lineTo(13, -112); c.fill()
  c.restore()
  c.strokeStyle = AMBER
  c.lineWidth = 6
  c.beginPath(); c.moveTo(W / 2 - 62, 192); c.lineTo(W / 2 - 22, 192); c.moveTo(W / 2 + 22, 192); c.lineTo(W / 2 + 62, 192); c.moveTo(W / 2, 182); c.lineTo(W / 2, 202); c.stroke()

  // Middle: the flight
  c.save()
  c.translate(W, 0)
  say(read('phase'), 22, 46, 32, BLUE, 'left', 290)
  say(read('clock'), W - 22, 46, 30, INK, 'right', 170)
  say('Speed', 22, 102, 22, DIM)
  say(read('speed'), 22, 160, 60, INK, 'left', 210)
  say('km/h', 22, 190, 22, DIM)
  say('Altitude', 270, 102, 22, DIM)
  say(read('altitude'), 270, 160, 60, INK, 'left', 210)
  say(read('altitude-unit'), 270, 190, 22, DIM)
  c.fillStyle = '#1d2836'
  c.fillRect(22, 214, W - 44, 2)
  say(read('sink-label'), 22, 252, 22, DIM)
  say(`${read('sink')} m/s`, W - 22, 252, 28, INK, 'right')
  if ($('target-box').style.visibility !== 'hidden' || $('target-box').classList.contains('count')) {
    say(read('target-label'), 22, 304, 22, DIM, 'left', 190)
    say(read('miss'), W - 22, 304, 28, $('miss').classList.contains('good') ? GREEN : INK, 'right', 270)
  }
  c.restore()

  // Right: engines, tanks and hull
  c.save()
  c.translate(W * 2, 0)
  say('Systems', 22, 38, 24, DIM)
  const bars: [string, string, number, string][] = [
    ['Thrust', read('throttle'), s.result ? 0 : s.power, BLUE],
    ['Propellant', read('fuel'), s.prop / VEHICLES[s.id].prop, GREEN],
    ['Hull stress', `${Math.round(Math.min(1, s.stress) * 100)}%`, s.stress, s.stress > 0.7 ? '#ff5a4a' : AMBER],
  ]
  bars.forEach(([name, value, share, color], i) => {
    const y = 88 + i * 70
    say(name, 22, y, 24)
    say(value, W - 22, y, 24, INK, 'right')
    c.fillStyle = '#1d2836'; c.fillRect(22, y + 12, W - 44, 14)
    c.fillStyle = color; c.fillRect(22, y + 12, (W - 44) * Math.min(1, Math.max(0, share)), 14)
  })
  ;[['Trunk', s.trunk || s.id !== 'dragon'], ['Nose open', s.door > 0.5], ['Chutes', s.chutes > 0]].forEach(([name, on], i) => {
    c.fillStyle = on ? '#164a30' : '#131c27'
    c.fillRect(22 + i * 159, 284, 150, 38)
    say(name as string, 97 + i * 159, 311, 22, on ? GREEN : DIM, 'center', 140)
  })
  c.restore()
}
