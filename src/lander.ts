// Starship HLS and its tanker, from SpaceX's renders. Heights are metres above the skirt.
import * as THREE from 'three'
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { LEG, legPose } from './leg.ts'
import { add, addEngines, addNozzles, addSwivelling, box, buildShip, dark, DROGUES, engineBay, engineLayout, lathe, MOUTH, SHIP_EXIT, shipHull, tube } from './rockets.ts'
import { deg } from './vehicles.ts'

const close = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 } // for sheets that lie flush on the hull
const paint = new THREE.MeshStandardMaterial({ color: 0xe6e7e6, roughness: 0.5, metalness: 0.02 })
const line = new THREE.MeshStandardMaterial({ color: 0x9a9da0, roughness: 0.6, ...close })
const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.35, 1.1), ...close })
const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 1.5, 2.4) })
const cabin = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.08, 0.98, 0.8) })
const rod = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.35, metalness: 0.6 })
const strut = new THREE.MeshStandardMaterial({ color: 0x9a9da1, roughness: 0.5, metalness: 0.35 })
const black = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.6, metalness: 0.05 })
const inside = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }) // walls of the openings, darker deeper in
const bell = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.5, metalness: 0.7, side: THREE.DoubleSide })

const BAND = { low: 30.85, high: 32.85 } // the black band with the landing engines
const LIFT = 0 // degrees around the hull: the elevator. The cameras look from about 18, as in SpaceX's pictures
const HATCH = { low: 34.1, high: 36.7, wide: 37, out: 3.7 } // the door is this many degrees wide and slides this far out
const CAGE = { wide: 2.6, high: 2.2, deep: 3 } // the elevator
const SMALL = Array.from({ length: 18 }, (_, i) => LIFT + 30 + Math.floor(i / 3) * 60 + ((i % 3) - 1) * 12) // degrees around the hull: landing engines in six groups of three

/** Puts a part on the hull, `angle` degrees from the side that faces the camera. */
const onHull = (g: THREE.BufferGeometry, r: number, angle: number, y: number) => g.translate(0, y, r).rotateY(angle * deg)

/** Where the landing engines' flames start, and which way they go. */
export const smallNozzles = (r: number) => SMALL.map((angle) => {
  const a = angle * deg
  return { at: new THREE.Vector3(Math.sin(a) * (r - 0.25), 32.25, Math.cos(a) * (r - 0.25)), way: new THREE.Vector3(Math.sin(a) * 0.53, -0.85, Math.cos(a) * 0.53) }
})

/** The thrusters that push the ship east, west, up and down: gas leaves the other way. */
export const pushers = (r: number) => {
  const spot = (x: number, y: number, z: number, wx: number, wy: number) => ({ at: new THREE.Vector3(x, y, z), way: new THREE.Vector3(wx, wy, 0) })
  const side = (k: number) => [spot(k * r, 10.2, 0, k, 0), spot(k * r, 36, 0, k, 0)]
  const along = (y: number, k: number) => [-1, 1].map((x) => spot(x * r, y, 0, x * 0.5, k * 0.87)) // flat in the hull, so the gas leaves at a slant
  return { east: side(-1), west: side(1), up: along(9, -1), down: along(30, 1) }
}

/** Stretches a bar of length 1 between two points. */
const up = new THREE.Vector3(0, 1, 0)
function stretch(bar: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  const way = to.clone().sub(from)
  bar.scale.y = Math.max(0.001, way.length())
  bar.position.copy(from).addScaledVector(way, 0.5)
  bar.quaternion.setFromUnitVectors(up, way.normalize())
}

const radiusAt = (y: number) => shipHull(y, y + 0.01)[0][0]

/** A sheet that follows the hull, `wide` degrees around it. */
function sheet(from: number, to: number, angle: number, wide: number, grow = 0) {
  const steps = to <= 38 ? 1 : 8
  const outline = Array.from({ length: steps + 1 }, (_, i) => {
    const y = from + ((to - from) * i) / steps
    return new THREE.Vector2(radiusAt(y) + grow, y)
  })
  return new THREE.LatheGeometry(outline, Math.max(2, Math.ceil(wide / 4)), (angle - wide / 2) * deg, wide * deg)
}

/** An opening in the hull: half its width and height, `square` 2 for an oval and more for a box, and how far it goes in and up. */
interface Hole { angle: number; cell: number; w: number; h: number; square: number; deep: number; rise: number; shade: [rim: number, end: number] }

/** The hull around one opening, `cell` degrees wide, the walls of the opening, and what closes it at the end. */
function opening(o: Hole, from: number, to: number) {
  const N = 40, middle = (from + to) / 2, rings = Math.max(2, Math.ceil(o.cell / 6)), depths = 5
  const build = (rows: number, at: (k: number, c: number, s: number) => [angle: number, y: number, inward: number, up: number], shade?: (k: number) => number) => {
    const position: number[] = [], normal: number[] = [], color: number[] = [], index: number[] = []
    for (let k = 0; k <= rows; k++) for (let i = 0; i <= N; i++) {
      const [angle, y, inward, up] = at(k, Math.cos(((i % N) / N) * Math.PI * 2), Math.sin(((i % N) / N) * Math.PI * 2)) // i % N: the last point is exactly the first
      const a = o.angle * deg + angle, r = radiusAt(y) - inward, slope = (radiusAt(y - 0.05) - radiusAt(y + 0.05)) / 0.1
      position.push(Math.sin(a) * r, y + up, Math.cos(a) * r)
      normal.push(...new THREE.Vector3(Math.sin(a), slope, Math.cos(a)).normalize().toArray())
      if (shade) color.push(shade(k), shade(k), shade(k))
      if (k < rows && i < N) { const p = k * (N + 1) + i, q = p + N + 1; index.push(p, q, q + 1, p, q + 1, p + 1) }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    if (shade) g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
    else g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2))
    g.setIndex(index)
    return g
  }
  const bend = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / o.square)
  const rim = (c: number, s: number): [number, number] => [(bend(c) * o.w) / radiusAt(middle), middle + bend(s) * o.h]
  const skin = build(rings, (k, c, s) => {
    const [a, y] = rim(c, s), most = Math.max(Math.abs(c), Math.abs(s)), f = k / rings
    return [a + ((c / most) * (o.cell / 2) * deg - a) * f, y + (middle + ((s / most) * (to - from)) / 2 - y) * f, 0, 0]
  })
  const [first, last] = o.shade
  const walls = build(depths, (k, c, s) => [...rim(c, s), (o.deep * k) / depths, (o.rise * k) / depths], (k) => first + (last - first) * Math.sqrt(k / depths))
  walls.computeVertexNormals()
  const end = build(1, (k, c, s) => { const [a, y] = rim(c, s); return [a * k, middle + (y - middle) * k, o.deep, o.rise] })
  return { skin, walls, end }
}

/** A ring of hull with openings in it, `start` to `stop` degrees around. */
function belt(from: number, to: number, holes: Hole[], start = 0, stop = 360) {
  const cut = holes.map((o) => opening(o, from, to)), skin = cut.map((c) => c.skin)
  let at = start
  for (const o of [...holes].sort((a, b) => a.angle - b.angle)) {
    const edge = o.angle - o.cell / 2
    if (edge > at + 0.01) skin.push(sheet(from, to, (at + edge) / 2, edge - at))
    at = o.angle + o.cell / 2
  }
  if (stop > at + 0.01) skin.push(sheet(from, to, (at + stop) / 2, stop - at))
  return { skin, walls: cut.map((c) => c.walls), ends: cut.map((c) => c.end) }
}

/** The outline of a door, flush with the hull. */
const outline = (low: number, high: number, angle: number, wide: number) => [
  ...[low, high].map((y) => sheet(y, y + 0.035, angle, wide, 0.008)), ...[-1, 1].map((side) => sheet(low, high, angle + (side * wide) / 2, 0.45, 0.008)),
]

/** A picture for a sheet, drawn in metres from its top left corner. */
export function flag(c: CanvasRenderingContext2D, x: number, y: number, wide: number) {
  const stripe = wide * 0.0418
  c.fillStyle = '#f4f4f4'
  c.fillRect(x, y, wide, stripe * 13)
  c.fillStyle = '#b3242f'
  for (let i = 0; i < 7; i++) c.fillRect(x, y + i * 2 * stripe, wide, stripe)
  c.fillStyle = '#27365f'
  c.fillRect(x, y, wide * 0.41, stripe * 7)
}

export function picture(wide: number, high: number, draw: (c: CanvasRenderingContext2D) => void, detail = 150) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(wide * detail)
  canvas.height = Math.round(high * detail)
  const c = canvas.getContext('2d')!
  c.scale(canvas.width / wide, canvas.height / high)
  draw(c)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.anisotropy = 8
  return map
}

const QUARTER = (Math.PI / 2) * 4.5 // metres around the hull
let skins: Record<'foot' | 'hatch' | 'mark' | 'beam', THREE.Material> | null = null
function makeSkins() {
  /** The black foot, with one tall panel in each `wide` metres of it. */
  const footing = (wide: number, ring: number, top: number, high: number, low: number) => {
    const map = picture(wide, 8, (c) => {
      const m = wide / 2, edge = 8 - ring
      c.fillStyle = '#1a1b1e'
      c.beginPath()
      c.moveTo(0, 8)
      c.lineTo(0, edge)
      c.arcTo(m - low, edge, m - high, 8 - top, 0.45)
      c.arcTo(m - high, 8 - top, m, 8 - top, 0.4)
      c.arcTo(m + high, 8 - top, m + low, edge, 0.4)
      c.arcTo(m + low, edge, wide, edge, 0.45)
      c.lineTo(wide, edge)
      c.lineTo(wide, 8)
      c.fill()
    }, 145)
    map.repeat.x = Math.round((4 * QUARTER) / wide)
    return map
  }
  const hatch = picture(2.9, 2.6, (c) => {
    c.fillStyle = '#e9eae9'
    c.fillRect(0, 0, 2.9, 2.6)
    c.strokeStyle = '#8d9094'
    c.lineWidth = 0.04
    c.strokeRect(0.02, 0.02, 2.86, 2.56)
    // The flag
    flag(c, 1.1, 1.45, 0.7)
    // NASA's lettering
    c.translate(0.32, 0.55)
    c.scale(0.62, 0.62)
    c.strokeStyle = '#d5281f'
    c.lineWidth = 0.17
    c.lineJoin = 'round'
    const a = (x: number) => { c.moveTo(x, 1); c.lineTo(x + 0.31, 0.14); c.quadraticCurveTo(x + 0.4, -0.08, x + 0.49, 0.14); c.lineTo(x + 0.8, 1) }
    c.beginPath()
    c.moveTo(0, 1); c.lineTo(0, 0.2); c.bezierCurveTo(0, -0.05, 0.2, -0.05, 0.28, 0.15)
    c.lineTo(0.5, 0.85); c.bezierCurveTo(0.58, 1.05, 0.78, 1.05, 0.78, 0.8); c.lineTo(0.78, 0)
    a(0.98)
    c.moveTo(2.68, 0.04); c.lineTo(2.18, 0.04); c.bezierCurveTo(1.86, 0.04, 1.86, 0.5, 2.18, 0.5)
    c.lineTo(2.42, 0.5); c.bezierCurveTo(2.76, 0.5, 2.76, 0.96, 2.42, 0.96); c.lineTo(1.9, 0.96)
    a(2.83)
    c.stroke()
  }, 220)
  const mark = picture(1.6, 0.9, (c) => { // the X with its long tail
    c.strokeStyle = '#1b1d20'
    c.lineWidth = 0.12
    c.beginPath(); c.moveTo(0.12, 0.3); c.lineTo(0.66, 0.82); c.stroke()
    c.lineWidth = 0.09
    c.beginPath(); c.moveTo(0.1, 0.82); c.quadraticCurveTo(0.65, 0.2, 1.5, 0.1); c.stroke()
  }, 200)
  const beam = picture(3, 3.6, (c) => { // lamp light on the hull, falling off downward
    const glow = c.createRadialGradient(1.5, 0, 0.1, 1.5, 0, 3.5)
    glow.addColorStop(0, 'rgba(255,255,255,0.85)')
    glow.addColorStop(1, 'rgba(255,255,255,0)')
    c.filter = 'blur(6px)'
    c.fillStyle = glow
    c.beginPath(); c.moveTo(1.2, 0); c.lineTo(1.8, 0); c.lineTo(2.8, 3.6); c.lineTo(0.2, 3.6); c.fill()
  }, 60)
  const clear = { transparent: true, depthWrite: false, ...close }
  const flat = (map: THREE.Texture, more: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ map, roughness: 0.6, metalness: 0.05, ...more })
  return {
    foot: flat(footing(QUARTER, 1.55, 7.95, 1.03, 1.65), clear), hatch: flat(hatch, close), mark: flat(mark, clear),
    beam: new THREE.MeshBasicMaterial({ map: beam, color: 0xfff6e6, transparent: true, opacity: 0.55, depthWrite: false, ...close }),
  }
}

/** A square bar between two points. */
function bar(a: [number, number, number], b: [number, number, number], thick = 0.06) {
  const from = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(from)
  const middle = from.addScaledVector(way, 0.5)
  return box(thick, way.length(), thick).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, way.normalize())).translate(middle.x, middle.y, middle.z)
}

/** The hatch's door on its two beams, and the elevator cage that hangs under them. Returns what moves them, by the seconds since touchdown. */
function buildElevator(group: THREE.Group, r: number, L: number, face: THREE.Material) {
  const lift = new THREE.Group()
  lift.position.y = L
  lift.rotation.y = LIFT * deg // its own +z points out
  group.add(lift)
  const { low, high, wide, out } = HATCH, thick = 0.12

  // The room behind the hatch. Only its inner faces show
  add(lift, box(3, high - low + 0.2, 3.35), new THREE.MeshStandardMaterial({ color: 0x54575b, emissive: 0x0b0c0d, roughness: 0.9, side: THREE.BackSide }), 0, (low + high) / 2, 2.475)

  const door = new THREE.Group()
  lift.add(door)
  add(door, sheet(low, high, 0, wide, 0.012), face)
  const edge = (a: [number, number], b: [number, number]) => new THREE.LatheGeometry([new THREE.Vector2(...a), new THREE.Vector2(...b)], 12, (-wide / 2) * deg, wide * deg)
  add(door, mergeGeometries([
    edge([r - thick, low], [r, low]), edge([r, high], [r - thick, high]), edge([r - thick, high], [r - thick, low]),
    ...[-1, 1].map((side) => onHull(box(0.03, high - low, thick), r - thick / 2, (side * (wide - 0.4)) / 2, (low + high) / 2)),
  ]), paint)
  const beams = out + 1.4
  add(door, mergeGeometries([-0.5, 0.5].map((x) => box(0.16, 0.24, beams).translate(x, high - 0.2, r - thick - beams / 2))), line)

  // The cage: y = 0 is its floor, z = 0 its middle. Open toward the hull and at the front
  const cage = new THREE.Group()
  lift.add(cage)
  const X = CAGE.wide / 2, Z = CAGE.deep / 2, H = CAGE.high, rail = H * 0.57
  add(cage, mergeGeometries([
    ...[-X, X].flatMap((x) => [
      bar([x, 0, Z], [x, H, Z], 0.09), bar([x, 0, -Z], [x, H, -Z], 0.09), bar([x, H, -Z], [x, H, Z], 0.12), bar([x, rail, -Z], [x, rail, Z]),
      bar([x, 0.2, -Z], [x, rail, Z], 0.05), bar([x, rail, -Z * 0.3], [x, 0.2, Z * 0.7], 0.05),
      box(0.05, 0.26, CAGE.deep).translate(x, 0.13, 0),
    ]),
    ...[-Z, Z].map((z) => bar([-X, H, z], [X, H, z], 0.1)),
    box(CAGE.wide, 0.04, CAGE.deep).translate(0, H, 0),
  ]), paint)
  add(cage, mergeGeometries([-X, X].map((x) => new ConvexGeometry([-0.02, 0.02].flatMap((d) => [ // the solid part of each side, wider at the foot
    new THREE.Vector3(x + d, 0, -Z), new THREE.Vector3(x + d, H, -Z), new THREE.Vector3(x + d, H, -Z + 0.55), new THREE.Vector3(x + d, 0, -Z + 1.15),
  ])))), paint)
  add(cage, box(CAGE.wide, 0.05, CAGE.deep), dark, 0, 0.03)
  const rails = new THREE.Group() // hand rails and a ramp that slide out at the front
  rails.position.z = Z
  cage.add(rails)
  add(rails, mergeGeometries([-X + 0.08, X - 0.3].flatMap((x) => [
    bar([x, 0, 0.05], [x, 1.1, 0.05], 0.045), bar([x, 1.1, 0.05], [x, 0.85, 1], 0.045), bar([x, 0.85, 1], [x, 0, 1], 0.045), bar([x, 0.02, 0.05], [x, 0.02, 1], 0.045),
  ])), paint)
  add(rails, box(CAGE.wide - 0.4, 0.03, 1), dark, -0.11, 0.015, 0.5)

  const cables = [{ z: Z * 0.75, w: 0.04 }, { z: -Z * 0.75, w: 0.02 }].map(({ z, w }) => ({ z, cable: add(lift, tube(w, 1, w, 8), paint) }))
  const ease = (t: number) => THREE.MathUtils.smoothstep(t, 0, 1)
  return (seconds: number) => {
    const slide = ease((seconds - 1.5) / 2.5), down = ease((seconds - 4) / 7), ramp = ease((seconds - 11) / 1)
    const hung = low + 0.04
    door.position.z = slide * out
    cage.position.set(0, hung - down * (hung + LEG.down - 0.02), r + 0.25 + Z - (1 - slide) * out)
    rails.scale.z = Math.max(0.001, ramp)
    rails.visible = ramp > 0
    for (const { z, cable } of cables) {
      const at = cage.position.z + z
      stretch(cable, new THREE.Vector3(0, high - 0.3, at), new THREE.Vector3(0, cage.position.y + H, at))
      cable.visible = down > 0
    }
  }
}

/** Builds the lander on `group`, standing on y = L. Returns what moves the legs, 0 folded and 1 out, and the elevator, by the seconds since touchdown. */
export function buildLander(group: THREE.Group, r: number, L: number): (open: number, landed: number) => void {
  const skin = (skins ??= makeSkins())
  const strip = 17 // degrees: the elevator's track

  // Hull, in rings from the foot up: sockets, the band with the landing engines, cabin windows, nose
  const engines: Hole[] = SMALL.map((angle) => ({ angle, cell: 12, w: 0.38, h: 0.72, square: 2, deep: 0.7, rise: 1.12, shade: [0.035, 0.002] })) // tubes that lean up into the hull
  const blue: Hole[] = [1, 2, 3, 4, 5].map((i) => ({ angle: LIFT + i * 60, cell: 24, w: 0.05, h: 0.2, square: 8, deep: 0.04, rise: 0, shade: [0.05, 0.05] }))
  const windows: Hole[] = Array.from({ length: 10 }, (_, i) => ({ angle: LIFT + (i - 4.5) * 7.9, cell: 7.9, w: 0.255, h: 0.69, square: 4.5, deep: 0.05, rise: 0, shade: [0.14, 0.1] }))
  const high = belt(39.5, 41.1, windows, LIFT - 180, LIFT + 180)
  const panes = windows.map((o) => opening({ ...o, w: 0.222, h: 0.657, deep: 0.035 }, 39.5, 41.1).end)
  const band = belt(BAND.low, BAND.high, [...engines, ...blue], LIFT + strip / 2, LIFT + 360 - strip / 2)
  const middle = (HATCH.low + HATCH.high) / 2, tall = HATCH.high - HATCH.low
  const hatch = belt(middle - 1.55, middle + 1.55, [{ angle: LIFT, cell: 42, w: ((HATCH.wide - 0.6) / 2) * deg * r, h: tall / 2 - 0.02, square: 24, deep: 0.3, rise: 0, shade: [0.5, 0.2] }], LIFT - 180, LIFT + 180)
  const around = (from: number, to: number) => sheet(from, to, 0, 360)
  add(group, mergeGeometries([
    around(0, BAND.low), sheet(BAND.low, BAND.high, LIFT, strip), around(BAND.high, middle - 1.54), ...hatch.skin, around(middle + 1.54, 39.51), ...high.skin,
  ]), paint, 0, L)
  add(group, lathe(shipHull(41.09, 52)), paint, 0, L)
  add(group, mergeGeometries(band.skin), black, 0, L)
  add(group, mergeGeometries([...high.walls, ...band.walls, ...hatch.walls]), inside, 0, L)
  add(group, mergeGeometries(band.ends.slice(0, SMALL.length)), new THREE.MeshBasicMaterial({ color: 0x030304 }), 0, L)
  add(group, mergeGeometries(band.ends.slice(SMALL.length)), glow, 0, L)
  add(group, mergeGeometries(high.ends), new THREE.MeshStandardMaterial({ color: 0x4a4c50, roughness: 0.7 }), 0, L)
  add(group, mergeGeometries(panes), cabin, 0, L)
  const bars = windows.map((o) => sheet(40.285, 40.315, o.angle, 5.6, -0.03)) // each window is split across the middle
  add(group, mergeGeometries(bars), dark, 0, L)
  const bells = SMALL.map((angle) => onHull(new THREE.CylinderGeometry(0.1, 0.3, 0.6, 24, 1, true).rotateX(-0.559), r - 0.45, angle, 32.57))
  add(group, mergeGeometries(bells), bell, 0, L)

  // The elevator, its rails on the hull and the outline of the cargo door
  add(group, mergeGeometries([-1, 1].map((side) => onHull(box(0.045, 34, 0.1), r, LIFT + (side * strip) / 2, 17))), line, 0, L).castShadow = false
  const elevator = buildElevator(group, r, L, skin.hatch)
  add(group, sheet(2.1, 3, LIFT + 3, 20.4, 0.012), skin.mark, 0, L)
  add(group, mergeGeometries(outline(36.75, 38.1, LIFT + 52, 38)), line, 0, L)

  // Lamps, flush with the hull, and their light on it
  add(group, mergeGeometries([sheet(37.62, 37.69, LIFT, 3, 0.012), ...[0, 90, 180, 270].map((a) => sheet(7.8, 7.96, LIFT + a, 10.5, 0.012))]), lamp, 0, L)
  add(group, mergeGeometries([sheet(36.72, 37.6, LIFT, 30, 0.014), ...[0, 90, 180, 270].map((a) => sheet(4.3, 7.8, LIFT + a, 38, 0.014))]), skin.beam, 0, L)

  // Black foot with a tall panel behind each leg
  add(group, sheet(0, 8, LIFT + 180, 360, 0.012), skin.foot, 0, L)

  const layout = engineLayout('hls')
  engineBay(group, r, L, 3.4, 12)
  addSwivelling(group, 'raptor', layout.slice(0, 3), L + SHIP_EXIT)
  addEngines(group, 'raptorVacuum', layout.slice(3), L + 0.05)

  const folded = legPose(0).long
  const across = (radius: number, wide: number, x: number, y: number) => tube(radius, wide, radius, 18).rotateX(Math.PI / 2).translate(x, y, 0) // a pin
  const half = (x: number) => 1 - (0.4 * x) / LEG.long // the plate narrows toward the toe
  const legs = [0, 1, 2, 3].map((k) => {
    const leg = new THREE.Group()
    leg.position.y = L
    leg.rotation.y = (LIFT + 45 + k * 90 - 90) * deg // its own +x points out
    group.add(leg)
    const { hinge, top, pin, rail, long } = LEG
    add(leg, mergeGeometries([-1, 1].flatMap((z) => [
      box(0.6, 0.34, 0.2).translate(hinge.x - 0.25, hinge.y, z * 0.55), box(0.42, 0.5, 0.08).translate(top.x - 0.1, top.y, z * 0.21), // brackets of the hinge and of the strut
      ...[0.54, 3].map((y) => box(0.24, 0.12, 0.2).translate(rail.x - 0.06, y, z * rail.z)),
    ])), dark)
    add(leg, mergeGeometries([across(0.06, 0.56, top.x, top.y), ...[-1, 1].map((z) => tube(0.05, 2.7).translate(rail.x, 1.7, z * rail.z))]), strut)

    const plate = new THREE.Group()
    plate.position.copy(hinge)
    leg.add(plate)
    const outline = new THREE.Shape([[0, -half(0)], [long, -half(long)], [long, half(long)], [0, half(0)]].map(([x, z]) => new THREE.Vector2(x, z)))
    const foot = new THREE.Shape([[1.75, -1.14], [2.25, -LEG.down - hinge.y], [2.8, -LEG.down - hinge.y], [2.88, -1.6], [2.5, -1.44]].map(([x, y]) => new THREE.Vector2(x, y).rotateAround(new THREE.Vector2(), -LEG.open))) // flat on the ground when the leg stands
    const lean = Math.atan(0.4 / long)
    add(plate, mergeGeometries([
      new THREE.ExtrudeGeometry(outline, { depth: 0.12, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.06, 0),
      new THREE.ExtrudeGeometry(foot, { depth: 1.2, bevelEnabled: false }).translate(0, 0, -0.6),
      ...[-1, 1].flatMap((z) => [
        box(long - 0.4, 0.2, 0.07).rotateY(z * lean).translate(long / 2 + 0.2, 0.1, z * (half(long / 2 + 0.2) - 0.035)), // stiff edges
        box(0.36, 0.32, 0.07).translate(pin.x, 0.18, z * 0.2),
      ]),
    ].map((g) => (g.index ? g.toNonIndexed() : g))), dark)
    add(plate, mergeGeometries([across(0.12, 2.04, 0, 0), across(0.06, 0.54, pin.x, pin.y)]), strut)

    const piston = add(leg, mergeGeometries([ // stands on the plate's pin, with the knee's collar around it
      tube(0.085, folded - 0.2).translate(0, (folded - 0.2) / 2, 0), across(0.15, 0.3, 0, 0), tube(0.14, 0.34).translate(0, LEG.knee, 0), across(0.07, 0.5, 0, LEG.knee),
    ]), strut)
    const sleeve = folded - LEG.knee - 0.25
    const cylinder = add(leg, mergeGeometries([tube(0.13, sleeve).translate(0, -sleeve / 2, 0), tube(0.155, 0.14).translate(0, 0.07 - sleeve, 0), across(0.15, 0.3, 0, 0)]), strut)
    const braces = [-1, 1].map((z) => ({ z, bar: add(leg, tube(0.07, 1, 0.07, 14), strut), slider: add(leg, mergeGeometries([box(0.17, 0.36, 0.2), new THREE.SphereGeometry(0.12, 16, 12)]), strut) }))
    return { plate, piston, cylinder, braces }
  })
  const { east, west, up, down } = pushers(r)
  addNozzles(group, [...east, ...west, ...up, ...down].map(({ at }) => ({ at, way: new THREE.Vector3(at.x, 0, 0) })), MOUTH.hls, L)

  return (open, landed) => {
    elevator(landed)
    const { swing, pin, knee, way, slider } = legPose(open)
    for (const { plate, piston, cylinder, braces } of legs) {
      plate.rotation.z = swing
      piston.position.copy(pin)
      cylinder.position.copy(LEG.top)
      piston.quaternion.copy(way)
      cylinder.quaternion.copy(way)
      for (const brace of braces) {
        brace.slider.position.set(LEG.rail.x, slider, brace.z * LEG.rail.z)
        stretch(brace.bar, brace.slider.position, knee)
      }
    }
  }
}

/** The tanker, as in SpaceX's film of refuelling in orbit: a Starship with no windows. Its steel side, -x, faces the lander. */
export function buildTanker(r: number) {
  const group = new THREE.Group()
  for (const { mesh, side } of buildShip(group, r, 0).flaps) mesh.rotation.y = -side * (Math.PI / 2 + 0.15)
  return group
}

/** The lander's four struts, that swing out of its +x side and into the tanker's cones. `apart` is the distance between the ships' middles then.
 * Returns what moves them: 0 along the hull and hidden, 1 straight out. */
export function buildStruts(r: number, apart: number) {
  const group = new THREE.Group()
  const arms = DROGUES.flatMap(([angle, y]) => [-1, 1].map((side) => {
    const x = Math.cos(angle * deg) * r, z = side * Math.sin(angle * deg) * r
    const long = apart - 2 * x - 0.25 // ends inside the cone
    add(group, new ConvexGeometry([ // the cover over the hinge
      ...[-0.42, 0.42].flatMap((dy) => [-0.4, 0.4].map((dz) => new THREE.Vector3(x - 0.45, y + dy, z + dz))), new THREE.Vector3(x + 0.5, y - 0.2, z), new THREE.Vector3(x + 0.5, y + 0.2, z),
    ]), rod)
    const arm = new THREE.Group()
    arm.position.set(x, y, z)
    group.add(arm)
    const along = (thin: number, thick: number, from: number, to: number) => tube(thin, to - from, thick, 14).translate(0, (from + to) / 2, 0)
    add(arm, mergeGeometries([along(0.13, 0.13, 0, long * 0.55), along(0.17, 0.17, long * 0.5, long * 0.57), along(0.085, 0.085, long * 0.55, long - 0.2), along(0.03, 0.13, long - 0.25, long)]), rod)
    add(arm, bar([0, 0.1, -side * 0.36], [0, long * 0.72, -side * 0.1], 0.07), rod) // the thin brace beside it
    return arm
  }))
  return {
    group,
    swing(out: number) {
      group.visible = out > 0
      for (const arm of arms) arm.rotation.z = -Math.PI + (out * Math.PI) / 2 // from pointing at the engines to pointing at the tanker
    },
  }
}
