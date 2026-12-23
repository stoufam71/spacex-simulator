// Rocket models, built from code. A model's origin is the bottom of the booster, +y points to the nose.
import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { inOrbit, upperPower, type State } from './sim.ts'
import { VEHICLES, type VehicleId } from './vehicles.ts'

/** Engine positions in metres, ordered so the first n are the ones lit when n engines burn. */
export function engineLayout(id: VehicleId): [number, number][] {
  const ring = (n: number, r: number, turn = 0): [number, number][] =>
    Array.from({ length: n }, (_, i) => {
      const a = turn + (i / n) * Math.PI * 2
      return [Math.cos(a) * r, Math.sin(a) * r]
    })
  if (id === 'starship') return [...ring(3, 0.95, 0.5), ...ring(10, 2.35), ...ring(20, 3.85)]
  if (id === 'ship') return [...ring(3, 1, Math.PI / 3), ...ring(3, 2.7)]
  const outer = ring(8, 1.25)
  return [[0, 0], outer[0], outer[4], outer[1], outer[2], outer[3], outer[5], outer[6], outer[7]]
}

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = true) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

function streaks(c: CanvasRenderingContext2D, w: number, h: number, count: number, color: string, alpha: number) {
  c.fillStyle = color
  for (let i = 0; i < count; i++) {
    c.globalAlpha = Math.random() * alpha
    c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 20 + Math.random() * h * 0.3)
  }
  c.globalAlpha = 1
}

const white = (soot: number) => canvasTexture(1024, 1024, (c) => {
  c.fillStyle = '#e8eaeb'
  c.fillRect(0, 0, 1024, 1024)
  const g = c.createLinearGradient(0, 1024, 0, 0)
  g.addColorStop(0, `rgba(38,34,32,${soot})`)
  g.addColorStop(0.35, `rgba(70,64,60,${soot * 0.55})`)
  g.addColorStop(0.62, `rgba(110,104,98,${soot * 0.25})`)
  g.addColorStop(0.64, 'rgba(110,104,98,0)')
  c.fillStyle = g
  c.fillRect(0, 0, 1024, 1024)
  streaks(c, 1024, 1024, 260 * soot, '#2c2826', 0.16)
  c.fillStyle = 'rgba(60,64,68,.35)'
  for (const y of [120, 365, 372, 640, 880]) c.fillRect(0, y, 1024, 2)
})

const steel = (rings: number) => {
  const paint = (rough: boolean) => canvasTexture(1024, 2048, (c) => {
    const step = 2048 / rings
    for (let i = 0; i < rings; i++) {
      const v = (rough ? 88 : 178) + Math.random() * (rough ? 34 : 20)
      c.fillStyle = `rgb(${v},${v},${rough ? v : v + 3})`
      c.fillRect(0, i * step, 1024, step + 1)
    }
    streaks(c, 1024, 2048, 700, rough ? '#fff' : '#5f646b', 0.1)
    streaks(c, 1024, 2048, 500, rough ? '#000' : '#f4f6f8', 0.12)
    for (let i = 0; i < rings; i++) {
      c.fillStyle = rough ? '#c8c8c8' : 'rgba(62,66,72,.75)'
      c.fillRect(0, i * step, 1024, 3)
      c.fillRect(Math.random() * 1024, i * step, 2, step)
    }
  }, !rough)
  return new THREE.MeshStandardMaterial({ map: paint(false), roughnessMap: paint(true), metalness: 0.92, roughness: 0.85 })
}

const dark = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.65, metalness: 0.3 })
const metal = new THREE.MeshStandardMaterial({ color: 0x8b9097, roughness: 0.42, metalness: 0.9 })

function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material)
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = true
  parent.add(m)
  return m
}

const tube = (r: number, h: number, r2 = r, segments = 64) => new THREE.CylinderGeometry(r2, r, h, segments, 1)
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)

function lathe(points: [number, number][], from = 0, angle = Math.PI * 2) {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 64, from, angle)
}

/** Smooth nose curve from radius r at y0 to a rounded tip at y0 + h. */
const nose = (r: number, y0: number, h: number, grow = 0): [number, number][] =>
  Array.from({ length: 25 }, (_, i) => {
    const t = i / 24
    return [Math.max(0.001, (r + grow) * Math.sqrt(1 - t ** 2.1)), y0 + h * t]
  })

/** Engine bell skin, throat at the top: fine cooling channels, tinted by heat towards the throat and sooty at the lip. */
const bellSkin = (throat: string, middle: string, lip: string, channels: number, roughness: number) => new THREE.MeshStandardMaterial({
  roughness, metalness: 0.85, side: THREE.DoubleSide,
  map: canvasTexture(1024, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256)
    g.addColorStop(0, lip)
    g.addColorStop(0.12, middle)
    g.addColorStop(0.65, middle)
    g.addColorStop(1, throat)
    c.fillStyle = g
    c.fillRect(0, 0, 1024, 256)
    c.fillStyle = 'rgba(0,0,0,.28)'
    for (let i = 0; i < channels; i++) c.fillRect((i / channels) * 1024, 0, 512 / channels, 256)
    streaks(c, 1024, 256, 60, '#1a1512', 0.25)
  }),
})

const ENGINES = {
  merlin: { r: 0.46, h: 1.35, throat: 0.3, skin: bellSkin('#8a6a50', '#6a5f58', '#3a3431', 128, 0.42) },
  merlinVacuum: { r: 1.35, h: 3, throat: 0.13, skin: bellSkin('#8d7a68', '#59534f', '#48423e', 64, 0.5) },
  raptor: { r: 0.58, h: 1.6, throat: 0.24, skin: bellSkin('#b08a62', '#a9a6a2', '#6b6460', 128, 0.32) },
  raptorVacuum: { r: 1.12, h: 2.6, throat: 0.14, skin: bellSkin('#b08a62', '#9c9a97', '#69635f', 128, 0.36) },
}
const inside = bellSkin('#060404', '#54443a', '#a38c7a', 96, 0.55)

/** One engine with the centre of its nozzle exit at the origin. Its plumbing is on the local x axis. */
function engineShape(kind: keyof typeof ENGINES) {
  const { r, h, throat } = ENGINES[kind]
  const rt = r * throat
  const spin = (points: [number, number][]) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 48)
  const pipe = (width: number, ...points: [number, number, number][]) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 16, width, 10)
  const hoop = (radius: number, width: number, y: number) => new THREE.TorusGeometry(radius, width, 8, 48).rotateX(Math.PI / 2).translate(0, y, 0)

  // Opens quickly below the throat, then straightens out
  const wall = (t: number) => rt + (r - rt) * (1 - (1 - t) ** 1.9) * (0.86 + 0.14 * t)
  const bell = (gap: number) => Array.from({ length: 21 }, (_, i): [number, number] => [wall(1 - i / 20) - gap, (h * i) / 20])
  const top = h + rt * 1.5
  const skin = spin(bell(0))
  const lining = spin([...bell(0.018), [rt * 1.6, top], [0.001, top]])
  const metalParts: THREE.BufferGeometry[] = [hoop(r - 0.006, 0.02, 0.012), hoop(wall(0.28) + 0.005, 0.016, h * 0.72)]
  const darkParts: THREE.BufferGeometry[] = [spin([[rt + 0.01, h], [rt * 1.8, top], [rt * 1.8, top + 0.35], [0.001, top + 0.35]])]

  if (kind === 'merlin') {
    metalParts.push(hoop(wall(0.6) + 0.005, 0.014, h * 0.4))
    darkParts.push(spin([[r * 0.93, 0.36], [r * 1.02, 0.46], [r * 1.02, 0.6]])) // heat blanket where the bell enters the base
    metalParts.push(pipe(0.055, [0.36, 0.75, 0.36], [0.37, 0.5, 0.37], [0.38, 0.27, 0.38])) // turbine exhaust, in the corner between bells
  } else if (kind === 'merlinVacuum') {
    metalParts.push(hoop(wall(0.7) + 0.005, 0.025, h * 0.3), hoop(wall(0.12) + 0.05, 0.09, h * 0.88))
  } else {
    // Raptor's two pumps stand beside the chamber: no shroud covers them on Raptor 3
    const y = h + 0.1
    metalParts.push(hoop(rt * 1.9, 0.055, y), tube(0.17, 0.75, 0.15, 24).translate(0.3, y + 0.5, 0), tube(0.14, 0.6, 0.13, 24).translate(-0.29, y + 0.45, 0),
      hoop(0.17, 0.03, 0).translate(0.3, y + 0.3, 0), hoop(0.14, 0.03, 0).translate(-0.29, y + 0.3, 0),
      pipe(0.06, [0.3, y + 0.2, 0], [0.3, y - 0.05, 0.12], [0.1, y - 0.02, 0.22]),
      pipe(0.05, [-0.29, y + 0.2, 0], [-0.3, y - 0.05, -0.1], [-0.1, y - 0.02, -0.22]),
      pipe(0.045, [0.3, y + 0.8, 0], [0.05, y + 0.95, 0.12], [-0.29, y + 0.7, 0]))
    darkParts.push(tube(0.1, 1, 0.1, 16).translate(0, y + 0.9, 0)) // mount, runs up into the tank
  }
  return mergeGeometries([skin, lining, mergeGeometries(metalParts), mergeGeometries(darkParts)], true)
}

/** Engines at the given positions, each turned so its plumbing points away from the middle. */
function addEngines(group: THREE.Group, kind: keyof typeof ENGINES, places: [number, number][], y: number) {
  const mesh = new THREE.InstancedMesh(engineShape(kind), [ENGINES[kind].skin, inside, metal, dark], places.length)
  const at = new THREE.Matrix4()
  places.forEach(([x, z], i) => mesh.setMatrixAt(i, at.makeRotationY(-Math.atan2(z, x)).setPosition(x, y, z)))
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  group.add(mesh)
}

/** The hollow end of a 9 m stage: a rim, the inner wall, and a ribbed plate the Raptors hang from. */
function engineBay(group: THREE.Group, r: number, y: number, depth: number, spokes: number) {
  const wall = r - 0.6 // leans inward, clear of the roots of the flaps
  add(group, toCreasedNormals(lathe([[r, y], [r - 0.12, y], [r - 0.12, y + 0.3], [wall, y + 1.3], [wall, y + depth]]), 0.5), bayWall)
  add(group, new THREE.CircleGeometry(wall, 64).rotateX(Math.PI / 2), bayPlate, 0, y + depth)
  const ribs: THREE.BufferGeometry[] = [1.65, 3.1].map((k) => new THREE.TorusGeometry(k, 0.07, 8, 64).rotateX(Math.PI / 2))
  for (let i = 0; i < spokes; i++) ribs.push(box(wall - 1.65, 0.3, 0.07).translate((wall + 1.65) / 2, -0.1, 0).rotateY(((i + 0.5) / spokes) * Math.PI * 2))
  add(group, mergeGeometries(ribs), metal, 0, y + depth)
}
const shield = new THREE.MeshStandardMaterial({ color: 0x2c2b2b, roughness: 0.9, metalness: 0.1, side: THREE.DoubleSide })
const bayWall = new THREE.MeshStandardMaterial({ color: 0x6d7278, roughness: 0.55, metalness: 0.7, side: THREE.DoubleSide })
const bayInside = new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.9, side: THREE.BackSide })
const bayPlate = new THREE.MeshStandardMaterial({ color: 0x7a7f86, roughness: 0.6, metalness: 0.5 })

/** A real lattice, so light and sky show through. Hinge at the origin, extends along +y. */
function gridFin(w: number, h: number, cells: number, depth: number) {
  const parts: THREE.BufferGeometry[] = []
  const thin = w * 0.016
  const diagonal = Math.PI / 4
  for (const x of [-w / 2, w / 2]) parts.push(box(thin * 3, h, depth).translate(x, h / 2, 0))
  for (const y of [0, h]) parts.push(box(w, thin * 3, depth).translate(0, y, 0))
  for (const turn of [diagonal, -diagonal])
    for (let i = -cells; i <= cells; i++) {
      // Clip each diagonal bar to the frame.
      const c = (i / cells) * (w + h) / 2
      const points: [number, number][] = []
      const slope = Math.sign(turn)
      for (const x of [-w / 2, w / 2]) { const y = slope * x + c; if (Math.abs(y) <= h / 2) points.push([x, y]) }
      for (const y of [-h / 2, h / 2]) { const x = (y - c) * slope; if (Math.abs(x) < w / 2) points.push([x, y]) }
      if (points.length < 2) continue
      const [[x0, y0], [x1, y1]] = points
      const length = Math.hypot(x1 - x0, y1 - y0)
      if (length < thin * 4) continue
      parts.push(box(length, thin, depth).rotateZ(Math.atan2(y1 - y0, x1 - x0)).translate((x0 + x1) / 2, (y0 + y1) / 2 + h / 2, 0))
    }
  return mergeGeometries(parts)
}

// Falcon's landing leg, in metres from its hinges: an A-frame with a narrow foot and two arms that meet the next legs at the base.
// `axis` is how far the line through both hinges is from the rocket's centre, `arch` the height of the opening between the arms.
const LEG = { length: 9.7, open: 1.98, axis: 1.435, arch: 4.3, wide: 1.36, deep: 0.58, strutTop: 5.5, strutEnd: 8.2, strutOut: 0.27, stages: 5, stage: 2.7 }

/** Where the sole is, y metres up the leg. The cut lies flat on the pad when the leg is open. */
const soleAt = (r: number, y: number) => r + 0.3 - LEG.axis + (y - 9.25) / Math.tan(LEG.open)

/** The leg's shell, folded against a hull of radius r: a flat face with slanted sides, hollow behind for the strut. */
function legShell(r: number) {
  const { smoothstep, lerp } = THREE.MathUtils
  const rows = 60, inside = 8
  const halves = [1, -1].map((side) => {
    const points: number[] = [], index: number[] = []
    const ring = 4 + inside
    for (let j = 0; j <= rows + 1; j++) {
      const y = (Math.min(j, rows) / rows) * LEG.length
      const edge = lerp(LEG.wide, 0.42, Math.min(1, y / 8.6)) - 0.16 * Math.max(0, y - 8.8)
      const gap = Math.max(0, 1 - y / LEG.arch) ** 0.7 * (LEG.wide - 0.2)
      const face = edge * lerp(0.86, 0.55, Math.min(1, y / LEG.arch))
      const hull = (z: number) => Math.sqrt((r + 0.02) ** 2 - z * z) - LEG.axis
      const front = r + lerp(-0.06, LEG.deep, Math.min(1, y / 5) ** 0.8) - LEG.axis, rim = hull(edge) + 0.2
      const outer = (z: number) => Math.min(z < face ? front : lerp(front, rim, (z - face) / (edge - face)), soleAt(r, y))
      const hollow = smoothstep(y, 3.4, 4.4) * (1 - smoothstep(y, 8.45, 8.7))
      const back = (z: number) => lerp(hull(z), Math.max(hull(z), outer(z) - 0.08), hollow)
      const zs = [gap, Math.max(gap, face), edge, edge]
      for (let i = 0; i < ring; i++) {
        const z = i < 4 ? zs[i] : lerp(edge - 0.07 * hollow, gap, (i - 4) / (inside - 1))
        points.push(i === 3 ? hull(z) : i < 3 && j <= rows ? outer(z) : back(z), y, side * z) // the extra last row closes the tip
        if (j > rows) continue
        const a = j * ring + i, b = j * ring + ((i + 1) % ring)
        if (side > 0) index.push(a, a + ring, b, b, a + ring, b + ring)
        else index.push(a, b, a + ring, b, b + ring, a + ring)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    g.setIndex(index)
    return g
  })
  return toCreasedNormals(mergeGeometries(halves), 0.5)
}

export interface Rocket {
  id: VehicleId
  booster: THREE.Group
  upper: THREE.Group
  stackLength: number
  upperNozzle: { y: number; r: number }
  finTips: THREE.Vector3[]
  pose(s: State, dt: number): void
}

interface Flap { mesh: THREE.Object3D; side: number; end: number }
interface Ship { flaps: Flap[]; door: THREE.Object3D; load: THREE.Object3D }

/** The slot the satellites leave through, on the side without tiles. Its size is an estimate. */
export const SLOT = { y: 31.15, height: 1.5, half: 0.86 } // half: half its width, radians around the hull

const satelliteBody = mergeGeometries([box(3.2, 0.22, 6.4), box(2.2, 0.12, 1.4).translate(0, 0.17, -1.6), box(2.2, 0.12, 1.4).translate(0, 0.17, 1.6)])
const satelliteWing = box(3, 0.05, 9).translate(0, 0, 4.5)
const satelliteSkin = new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.45, metalness: 0.6 })
const solar = new THREE.MeshStandardMaterial({ color: 0x24407e, roughness: 0.3, metalness: 0.55 })

/** A flat satellite. Its solar wings are folded away until they are scaled up along z. */
export function buildSatellite() {
  const group = new THREE.Group()
  add(group, satelliteBody, satelliteSkin)
  const wings = [1, -1].map((side) => {
    const wing = add(group, satelliteWing, solar, 0, 0, side * 3.2)
    wing.scale.z = side * 0.001
    return wing
  })
  return { group, wings }
}

/** Starship, standing on y = L. Its tiled belly faces +x. */
const SHIP_EXIT = -0.4 // height of the ship's inner nozzle exits

function buildShip(group: THREE.Group, r: number, L: number): Ship {
  const flaps: Flap[] = []
  const ship = steel(22)
  const tiles = new THREE.MeshStandardMaterial({
    color: 0x24262a, roughness: 0.8, metalness: 0.05,
    map: canvasTexture(1024, 1024, (c) => {
      c.fillStyle = '#d8d8d8'
      c.fillRect(0, 0, 1024, 1024)
      for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
        const g = 175 + Math.random() * 70
        c.fillStyle = `rgb(${g},${g},${g})`
        c.fillRect(x * 16 + (y % 2) * 8, y * 8, 15, 7)
      }
    }),
  })
  const S = L + 38
  // A piece of the hull, with the steel running on from one piece to the next
  const barrel = (from: number, to: number, start = 0, turn = Math.PI * 2, radius = r) => {
    const g = new THREE.CylinderGeometry(radius, radius, to - from, Math.ceil(turn * 10.2), 1, true, start, turn).translate(0, (from + to) / 2, 0)
    const uv = g.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (start + uv.getX(i) * turn) / (Math.PI * 2), (from + uv.getY(i) * (to - from)) / 38)
    return g
  }
  const low = SLOT.y - SLOT.height / 2, high = SLOT.y + SLOT.height / 2, west = Math.PI * 1.5
  add(group, mergeGeometries([barrel(0, low), barrel(high, 38), barrel(low, high, west + SLOT.half, Math.PI * 2 - 2 * SLOT.half)]), ship, 0, L)
  add(group, new THREE.CylinderGeometry(r - 0.12, r - 0.12, 3, 48), bayInside, 0, L + SLOT.y)
  const door = add(group, barrel(low - 0.05, high + 0.05, west - SLOT.half - 0.03, 2 * SLOT.half + 0.06, r - 0.05), ship, 0, L)
  const load = new THREE.Group() // the next two satellites
  load.position.y = L + SLOT.y
  for (const y of [-0.3, 0.3]) add(load, satelliteBody, satelliteSkin, 0, y)
  load.visible = false
  group.add(load)
  add(group, lathe(nose(r, S, 14)), ship)
  add(group, new THREE.CylinderGeometry(r + 0.07, r + 0.07, 37.6, 48, 1, true, 0, Math.PI), tiles, 0, L + 19.2)
  add(group, lathe(nose(r, S, 14, 0.07), 0, Math.PI), tiles)
  const layout = engineLayout('ship')
  engineBay(group, r, L, 2.6, 12)
  addEngines(group, 'raptor', layout.slice(0, 3), L + SHIP_EXIT)
  addEngines(group, 'raptorVacuum', layout.slice(3), L - 0.9)
  const flap = (w: number, h: number, top: number) => {
    const shape = new THREE.Shape([[0, 0], [w, 0], [w, h * top], [0, h]].map(([x, y]) => new THREE.Vector2(x, y)))
    return new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 2 }).translate(0, 0, -0.3)
  }
  for (const side of [-1, 1]) {
    const aft = add(group, flap(4.2, 12, 0.62), tiles, 0.6, L + 1.5, side * (r - 0.2))
    const shoulder = new THREE.Group() // forward flaps sit toward the side away from the heat, 140 degrees apart
    shoulder.rotation.y = -side * 0.35
    group.add(shoulder)
    const fore = add(shoulder, flap(2.7, 7.5, 0.42), tiles, 0, S + 1.5, side * (r - 0.75))
    flaps.push({ mesh: aft, side, end: 1 }, { mesh: fore, side, end: -1 })
  }
  // Docking drogues for refuelling in orbit, on the side away from the heat
  for (const y of [9, 34]) for (const a of [-0.45, 0.45]) {
    const port = new THREE.Group()
    port.position.set(-Math.cos(a) * r, L + y, Math.sin(a) * r)
    port.rotation.set(0, a, Math.PI / 2)
    add(port, tube(0.75, 0.36, 0.62, 32), metal)
    add(port, tube(0.42, 0.06, 0.42, 32), dark, 0, 0.17)
    group.add(port)
  }
  return { flaps, door, load }
}

const FIN_TURN = 0.45 // radians, the furthest a grid fin turns

export function buildRocket(id: VehicleId): Rocket {
  const v = VEHICLES[id]
  const booster = new THREE.Group()
  const upper = new THREE.Group()
  const L = v.length
  const r = v.radius
  const fins: { hinge: THREE.Object3D; angle: number }[] = []
  const legs: { hinge: THREE.Object3D; strut: THREE.Object3D }[] = []
  let flaps: Flap[] = []
  let ship: Ship | null = null
  let spread = 0 // how far the ship's flaps are out, 0 to 1
  let finTurn = 0
  let deploy = 0
  let lean = 1 // share of the tilt left after touchdown, as the rocket settles onto its legs

  const layout = engineLayout(id)
  const small = id === 'falcon'
  const er = small ? ENGINES.merlin.r : ENGINES.raptor.r
  const glowMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const glows = new THREE.InstancedMesh(new THREE.CircleGeometry(er * 0.9, 20).rotateX(Math.PI / 2), glowMaterial, layout.length)
  const at = new THREE.Matrix4()
  glows.frustumCulled = false
  booster.add(glows)
  // The upper stage's engines glow one by one too. Falcon's single big bell only glows deep inside
  const upperGlow = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const upperPlaces = small ? [[0, 0]] : engineLayout('ship')
  const upperGlows = new THREE.InstancedMesh(new THREE.CircleGeometry(small ? 0.5 : er * 0.9, 20).rotateX(Math.PI / 2), upperGlow, upperPlaces.length)
  upperPlaces.forEach(([x, z], i) => upperGlows.setMatrixAt(i, at.makeTranslation(x, L + (small ? -2.2 : SHIP_EXIT + 0.06), z)))
  upperGlows.frustumCulled = false
  upper.add(upperGlows)
  if (id !== 'ship') addEngines(booster, small ? 'merlin' : 'raptor', layout, 0)

  /** A pivot on the hull whose local +x points away from the rocket. */
  const mount = (angle: number, y: number, radius = r) => {
    const g = new THREE.Group()
    g.rotation.y = -angle
    const pivot = new THREE.Group()
    pivot.position.set(radius, y, 0)
    g.add(pivot)
    booster.add(g)
    return pivot
  }

  const finY = small ? L - 4 : L - 11
  const fin = small ? gridFin(1.7, 2, 5, 0.2) : gridFin(6.6, 7.6, 6, 0.7)
  fin.rotateY(Math.PI / 2)
  const finAngles = id === 'ship' ? [] : small ? [1, 3, 5, 7].map((k) => (k * Math.PI) / 4) : [Math.PI / 2, 0, -Math.PI / 2]
  for (const angle of finAngles) {
    const pivot = mount(angle, finY, r + 0.15)
    add(pivot, box(0.5 * er * 3, 0.5 * er * 2, er * 3), dark)
    const hinge = new THREE.Group()
    add(hinge, fin, small ? metal : dark, 0.1, 0.2, 0)
    pivot.add(hinge)
    fins.push({ hinge, angle })
    if (!small && angle) add(pivot, box(1.4, 0.4, 1.6), metal, 1, -0.6) // hardpoint: the arms take the weight here
  }

  if (small) {
    const hull = new THREE.MeshStandardMaterial({ map: white(0.75), roughness: 0.45, metalness: 0.05 })
    add(booster, new THREE.CylinderGeometry(r, r, L - 9, 64, 1, true), hull, 0, 1.2 + (L - 9) / 2)
    add(booster, tube(r + 0.02, 7.8), dark, 0, L - 3.9)
    add(booster, lathe([[r + 0.12, 0.55], [r + 0.05, 2.05], [r - 0.02, 2.05]]), dark)
    add(booster, box(0.35, L - 10, 0.5), dark, 0, L / 2 - 1, r)
    // Base heat shield: a plate with an opening and a bay for each engine
    const plate = new THREE.Shape().absarc(0, 0, r + 0.12, 0, Math.PI * 2)
    plate.holes.push(...layout.map(([x, z]) => new THREE.Path().absarc(x, -z, 0.43, 0, Math.PI * 2)))
    add(booster, new THREE.ShapeGeometry(plate, 32).rotateX(-Math.PI / 2), shield, 0, 0.55)
    const base: THREE.BufferGeometry[] = [new THREE.TorusGeometry(r - 0.02, 0.05, 8, 64).rotateX(Math.PI / 2), new THREE.TorusGeometry(0.64, 0.025, 8, 48).rotateX(Math.PI / 2)]
    for (let i = 0; i < 8; i++) base.push(box(r - 0.68, 0.09, 0.035).translate((r + 0.64) / 2, 0, 0).rotateY(((i + 0.5) / 8) * Math.PI * 2))
    add(booster, mergeGeometries(base), metal, 0, 0.53)
    const leg = new THREE.MeshStandardMaterial({ color: 0x27292c, roughness: 0.5, metalness: 0.2 })
    const wornMetal = new THREE.MeshStandardMaterial({ color: 0x5d6064, roughness: 0.6, metalness: 0.6 })
    const shell = legShell(r), strutX = r - LEG.axis + LEG.strutOut
    const stud = new THREE.SphereGeometry(0.16, 24, 12).scale(0.4, 1, 1).rotateZ(LEG.open - Math.PI / 2) // on the sole
    // Pointed cap on the hull above the folded foot. It stays there when the leg opens.
    const cap = new THREE.CylinderGeometry(0.06, 0.4, 1, 4, 1).rotateY(Math.PI / 4).scale(0.5, 1, 1)
    for (let i = 0; i < 4; i++) {
      const pivot = mount((i * Math.PI) / 2 + Math.PI / 4, 1.2, LEG.axis)
      const hinge = new THREE.Group()
      add(hinge, shell, leg)
      add(hinge, stud, dark, soleAt(r, 9.25) - 0.02, 9.25)
      add(hinge, tube(0.13, 0.5, 0.13, 16).rotateX(Math.PI / 2), metal, strutX, LEG.strutEnd) // strut pin
      for (const side of [-1, 1]) add(pivot, tube(0.13, 0.34, 0.13, 16).rotateX(Math.PI / 2), wornMetal, 0.05, 0, side * (LEG.wide - 0.12)) // hinge pins
      add(pivot, box(0.4, 0.55, 0.5), dark, r - LEG.axis + 0.08, LEG.strutTop) // strut mount
      add(pivot, cap, leg, r - LEG.axis, LEG.length + 0.52)
      pivot.add(hinge)

      // Telescoping strut: thin at the hull, each stage slides out into a thicker one
      const strut = new THREE.Group()
      strut.position.set(strutX, LEG.strutTop, 0)
      for (let k = 0; k < LEG.stages; k++) {
        const w = 0.14 + k * 0.025
        const stage = add(strut, tube(w, LEG.stage, w, 20).translate(0, LEG.stage / 2, 0), leg)
        add(stage, tube(w + 0.025, 0.14, w + 0.025, 20), dark, 0, 0.07) // collar
      }
      pivot.add(strut)
      legs.push({ hinge, strut })
    }

    const clean = new THREE.MeshStandardMaterial({ map: white(0), roughness: 0.38, metalness: 0.05 })
    add(upper, tube(r, 11.5), clean, 0, L + 5.75)
    addEngines(upper, 'merlinVacuum', [[0, 0]], L - 3)
    add(upper, tube(r, 1.6, 2.6), clean, 0, L + 12.3)
    add(upper, tube(2.6, 6.2), clean, 0, L + 16.2)
    add(upper, lathe(nose(2.6, L + 19.3, 6.8)), clean)
    add(upper, box(0.05, 12.8, 0.12), dark, 0, L + 19.2, 2.6)
  } else if (id === 'ship') {
    ship = buildShip(booster, r, 0)
    flaps = ship.flaps
    // Catch pins, level with the arms
    for (const side of [-1, 1]) add(booster, tube(0.3, 1.6, 0.3, 16).rotateX(Math.PI / 2), metal, 0, 38, side * (r + 0.6))
  } else {
    const hull = steel(39)
    const top = L - 3.6 // the tank ends here, the open hot-staging truss stands on it
    add(booster, new THREE.CylinderGeometry(r, r, top - 1.5, 64, 1, true), hull, 0, 1.5 + (top - 1.5) / 2)
    engineBay(booster, r, 1.5, 1.7, 20)
    add(booster, lathe(nose(r - 0.1, top, 1.5)), metal)
    const struts = Array.from({ length: 36 }, (_, i) => {
      const slant = Math.atan2(0.8, 3.4) * (i % 2 ? 1 : -1)
      return tube(0.13, Math.hypot(0.8, 3.4), 0.13, 10).rotateX(slant).translate(r - 0.2, 0, 0).rotateY(((i + 0.5) / 36) * Math.PI * 2)
    })
    add(booster, mergeGeometries(struts), metal, 0, L - 1.8)
    for (const y of [L - 0.15, top + 0.1]) add(booster, new THREE.TorusGeometry(r - 0.15, 0.17, 10, 72).rotateX(Math.PI / 2), metal, 0, y)
    for (const a of [0.9, Math.PI - 0.9, Math.PI + 0.9, -0.9]) add(mount(a, 14, r), box(1.1, 24, 1.7), hull)

    flaps = buildShip(upper, r, L).flaps
  }

  const glowColor = new THREE.Color(small ? 0xffc27a : 0xd9c8ff)
  const place = (group: THREE.Group, x: number, y: number, tilt: number) => {
    group.position.set(x - Math.sin(tilt) * v.ref, y - Math.cos(tilt) * v.ref, 0)
    group.rotation.z = -tilt
  }

  return {
    id, booster, upper,
    stackLength: small ? L + 26 : L + 52,
    upperNozzle: { y: small ? L - 3 : L - 0.6, r: small ? 1.3 : 3.2 },
    finTips: finAngles.map((a) => new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(r + (small ? 2.1 : 7.4)).setY(finY)),
    pose(s, dt) {
      const landed = small && s.phase === 'landing' && s.result?.ok
      lean = landed ? lean * Math.exp(-dt * 3) : 1
      place(booster, s.x, s.y, s.tilt * lean)
      if (s.upper) place(upper, s.upper.x, s.upper.y, s.upper.tilt)
      else place(upper, s.x, s.y, s.tilt)

      upperGlow.color.copy(glowColor).multiplyScalar(upperPower(s) * 4)
      upperGlows.visible = upperPower(s) > 0.02
      const power = s.result ? 0 : s.power
      glowMaterial.color.copy(glowColor).multiplyScalar(power * 4 + 0.02)
      layout.forEach(([x, z], i) => {
        const k = i < s.engines && power > 0.02 ? 1 : 0.0001
        glows.setMatrixAt(i, at.makeScale(k, k, k).setPosition(x, (id === 'ship' ? SHIP_EXIT : 0) + 0.06, z))
      })
      glows.instanceMatrix.needsUpdate = true

      // Folded back on the way up and for the catch, spread and working during the fall.
      if (ship) {
        ship.door.position.y = -1.65 * s.door // slides down inside the hull
        ship.load.visible = s.door > 0 && s.pairs > 0 && s.sinceRelease > 2.6
      }
      const falling = s.id === 'ship' && !s.on && !s.result && !inOrbit(s) && s.phase !== 'climb'
      spread = dt === 0 ? +falling : spread + (+falling - spread) * (1 - Math.exp(-dt * 3))
      for (const { mesh, side, end } of flaps)
        mesh.rotation.y = -side * (Math.PI / 2 - 0.25 + (s.id === 'ship' ? THREE.MathUtils.lerp(0.9, 0.05 + Math.max(-0.4, Math.min(0.4, end * s.spin * 2.5)), spread) : 0))

      const out = s.upper ? 1 : small ? 0 : 1
      const follow = 1 - Math.exp(-dt * 9)
      finTurn += ((s.result ? 0 : s.fins * FIN_TURN) - finTurn) * follow // eased twice, so quick corrections don't make the fins buzz
      for (const { hinge, angle } of fins) {
        hinge.rotation.z += (-out * (Math.PI / 2) - hinge.rotation.z) * Math.min(1, dt * 1.5)
        // Each fin turns about its own arm. Together they push the top sideways without rolling the rocket.
        hinge.rotation.x += (Math.sin(angle) * finTurn - hinge.rotation.x) * follow
      }

      const down = s.upper && s.phase === 'landing' && s.y < 700 ? 1 : 0
      deploy = dt === 0 || s.t === 0 ? down : Math.max(0, Math.min(1, deploy + (down ? dt / 2 : -1)))
      const ease = deploy * deploy * (3 - 2 * deploy)
      for (const { hinge, strut } of legs) {
        const a = ease * LEG.open
        hinge.rotation.z = -a
        const sin = Math.sin(a), cos = Math.cos(a)
        const x = strut.position.x
        const dx = x * (cos - 1) + LEG.strutEnd * sin, dy = LEG.strutEnd * cos - x * sin - LEG.strutTop
        strut.rotation.z = Math.atan2(-dx, dy)
        const slide = (Math.hypot(dx, dy) - LEG.stage) / (LEG.stages - 1)
        strut.children.forEach((stage, k) => { stage.position.y = k * slide })
      }
    },
  }
}
