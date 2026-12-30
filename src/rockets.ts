// Rocket models, built from code. A model's origin is the bottom of the booster, +y points to the nose.
import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { buildDragon, buildDragonRocket, buildStage, turning } from './capsule.ts'
import { ON_TOP } from './dragon.ts'
import { buildLander, flag, picture, pushers } from './lander.ts'
import { inOrbit, upperBase, upperPower, type State } from './sim.ts'
import { deg, VEHICLES, type VehicleId } from './vehicles.ts'

/** Engine positions in metres, ordered so the first n are the ones lit when n engines burn. */
export function engineLayout(id: VehicleId): [number, number][] {
  const ring = (n: number, r: number, turn = 0): [number, number][] =>
    Array.from({ length: n }, (_, i) => {
      const a = turn + (i / n) * Math.PI * 2
      return [Math.cos(a) * r, Math.sin(a) * r]
    })
  if (id === 'starship') return [...ring(3, 1.1, 0.5), ...ring(10, 2.5), ...ring(20, 4.4)] // the outer ring overhangs the hull
  if (id === 'ship' || id === 'hls') return [...ring(3, 1, Math.PI / 3), ...ring(3, 2.7)]
  if (id === 'upper') return [[0, 0]]
  if (id === 'dragon') return ring(4, 1, Math.PI / 4)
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

const white = () => canvasTexture(1024, 1024, (c) => {
  c.fillStyle = '#e8eaeb'
  c.fillRect(0, 0, 1024, 1024)
  c.fillStyle = 'rgba(60,64,68,.35)'
  for (const y of [120, 365, 372, 640, 880]) c.fillRect(0, y, 1024, 2)
})

const F9 = { skirt: 3.8, joint: 40.7 } // metres above the nozzles: top of the black engine section, foot of the black interstage

/** Falcon's tanks after some flights, from photos of landings: soot stays off the frosty tank and off the hull behind the folded legs. */
const flown = () => canvasTexture(1024, 1024, (c) => {
  const at = (y: number) => ((F9.joint - y) / (F9.joint - F9.skirt)) * 1024
  const band = (top: number, foot: number, from: string, to = from) => {
    const g = c.createLinearGradient(0, at(top), 0, at(foot))
    g.addColorStop(0, from)
    g.addColorStop(1, to)
    c.fillStyle = g
    c.fillRect(0, at(top), 1024, at(foot) - at(top))
  }
  band(F9.joint, 32.3, '#dedcd6', '#b9b4ab')
  band(32.3, 25.5, '#6d675f', '#857f76')
  band(18.4, F9.skirt, '#a7a198', '#7a746b')
  streaks(c, 1024, 1024, 900, '#2c2826', 0.34)
  streaks(c, 1024, 1024, 300, '#e4e0d8', 0.22)
  band(25.5, 18.4, '#e6e7e7')
  c.fillStyle = 'rgba(40,38,36,.7)'
  for (const y of [32.3, 25.5, 18.4]) c.fillRect(0, at(y), 1024, 3)
  c.fillStyle = 'rgba(214,210,202,.86)'
  for (const middle of [128, 384, 640, 896]) {
    c.beginPath()
    c.moveTo(middle - 104, 1030)
    c.lineTo(middle - 34, at(10.8))
    c.quadraticCurveTo(middle, at(11.7), middle + 34, at(10.8))
    c.lineTo(middle + 104, 1030)
    c.fill()
  }
})

/** SpaceX's wordmark: the middle of each letter and its outline, 30.7 high from y = 18.6 down. The X's tail runs on to x = 399. */
export const letters: [number, string][] = [
  [23.8, 'M37.5 30.5H10.9v-6.6h34.3c-.9-2.8-3.8-5.4-8.9-5.4H11.4c-5.7 0-9 2.1-9 6.7v4.9c0 4 3.4 6.3 8.4 6.3h26.9v7H1.5c.9 3.8 3.8 5.8 9 5.8h27.1c5.7 0 8.5-2.2 8.5-6.9v-4.9c0-4.3-3.3-6.6-8.6-6.9z'],
  [81, 'M91.8 18.6H59v30.7h9.3V37.5h24.2c6.7 0 10.4-2.3 10.4-7.7v-3.4c-.1-5-4.3-7.8-11.1-7.8zm3 9.8c0 2.2-.4 3.4-4 3.4H68.3l.1-8h22c4 0 4.5 1.2 4.5 3.3v1.3z'],
  [131.3, 'M129.9 17.3L124.3 24.2 133.8 37.3H114L109.1 42.5H137.7L142.6 49.3H153.6z'],
  [183.7, 'M171.4 23.9h34.8c-.9-3.6-4.4-5.4-9.4-5.4h-26c-4.5 0-8.8 1.8-8.8 6.7v17.2c0 4.9 4.3 6.7 8.8 6.7h26.3c6 0 8.1-1.7 9.1-5.8h-34.8V23.9z'],
  [239.9, 'M228.3 43.5V34.1H247V28.9H218.9V49.3H260.4V43.5zM219.9 18.6h41.9v5.4h-41.9z'],
  [299.5, 'M287.6 18.6H273l17.2 12.6c2.5-1.7 5.4-3.5 8-5l-10.6-7.6zm21.2 15.7c-2.5 1.7-5 3.6-7.4 5.4l13 9.5h14.7l-20.3-14.9zM399 .7c-80 4.6-117 38.8-125.3 46.9l-1.7 1.6h14.8C326.8 9.1 384.3 2 399 .7z'],
]

/** The blue lettering down the tank with the flag and F9 above it, from the picture on SpaceX's Falcon 9 page: letters 1.1 m wide, 1.54 m apart. */
const MARKS = { wide: 3.7, middle: 1.2 } // metres around the hull: the X's tail reaches far past the column
const lettering = () => picture(MARKS.wide, 19, (c) => {
  c.fillStyle = '#14264d'
  letters.forEach(([middle, shape], i) => {
    c.save()
    c.translate(MARKS.middle, 9.9 + i * 1.54)
    c.scale(0.0246, 0.0246)
    c.translate(-middle, -18.6)
    c.fill(new Path2D(shape))
    c.restore()
  })
  flag(c, 0.3, 1.9, 1.9)
  c.strokeStyle = '#26282b' // F9
  c.lineWidth = 0.09
  c.beginPath()
  c.moveTo(1.05, 1.6); c.lineTo(1.05, 1.05); c.lineTo(1.4, 1.05); c.moveTo(1.05, 1.3); c.lineTo(1.32, 1.3)
  c.moveTo(1.88, 1.2); c.arc(1.7, 1.2, 0.17, 0, Math.PI * 2); c.quadraticCurveTo(1.9, 1.5, 1.6, 1.6)
  c.stroke()
  c.fillStyle = '#c8202f' // the falcon's wings
  c.beginPath()
  c.moveTo(0.35, 0.05); c.quadraticCurveTo(0.6, 0.7, 1.15, 0.95); c.quadraticCurveTo(1.05, 0.7, 0.35, 0.05)
  c.moveTo(0.75, 0.42); c.quadraticCurveTo(1.2, 0.75, 1.9, 0.72); c.lineTo(2.1, 0.9); c.quadraticCurveTo(1.9, 0.5, 0.75, 0.42)
  c.fill()
}, 160)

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

export const dark = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.65, metalness: 0.3 })
export const metal = new THREE.MeshStandardMaterial({ color: 0x8b9097, roughness: 0.42, metalness: 0.9 })

export function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material)
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = true
  parent.add(m)
  return m
}

export const tube = (r: number, h: number, r2 = r, segments = 64) => new THREE.CylinderGeometry(r2, r, h, segments, 1)
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)

export function lathe(points: [number, number][], from = 0, angle = Math.PI * 2) {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 64, from, angle)
}

/** Smooth nose curve from radius r at y0 to a rounded tip at y0 + h. */
const nose = (r: number, y0: number, h: number, grow = 0): [number, number][] =>
  Array.from({ length: 25 }, (_, i) => {
    const t = i / 24
    return [Math.max(0.001, (r + grow) * Math.sqrt(1 - t ** 2.1)), y0 + h * t]
  })

/** Engine bell skin, throat at the top: fine cooling channels, tinted by heat towards the throat and sooty at the lip. */
const bellSkin = (throat: string, middle: string, lip: string, channels: number, roughness: number, metalness = 0.85) => new THREE.MeshStandardMaterial({
  roughness, metalness, side: THREE.DoubleSide,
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

// Raptor 3 is black all over, its pumps and pipes too: what looks white on test stand pictures is ice
const black = new THREE.MeshStandardMaterial({ color: 0x2b2b2d, roughness: 0.42, metalness: 0.35 })
const raptorSkin = bellSkin('#2a2a2b', '#343435', '#242425', 128, 0.42, 0.35)

const inside = bellSkin('#060404', '#54443a', '#a38c7a', 96, 0.55)
const raptorInside = bellSkin('#050404', '#1f1d1c', '#302e2d', 96, 0.5, 0.35)

const ENGINES = {
  merlin: { r: 0.46, h: 1.35, throat: 0.3, skin: bellSkin('#a8988a', '#b2b0ad', '#7d7873', 128, 0.32), inside, parts: metal },
  merlinVacuum: { r: 1.35, h: 3, throat: 0.13, skin: bellSkin('#8d7a68', '#59534f', '#48423e', 64, 0.5), inside, parts: metal },
  raptor: { r: 0.65, h: 1.6, throat: 0.24, skin: raptorSkin, inside: raptorInside, parts: black },
  raptorVacuum: { r: 1.12, h: 2.6, throat: 0.14, skin: raptorSkin, inside: raptorInside, parts: black },
}

/** One engine with the centre of its nozzle exit at the origin. Its plumbing is on the local x axis. */
function engineShape(kind: keyof typeof ENGINES) {
  const { r, h, throat } = ENGINES[kind]
  const rt = r * throat
  const around = 32, up = 12, fine = 6 // up to 39 engines are drawn at once
  const spin = (points: [number, number][]) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), around)
  const pipe = (width: number, ...points: [number, number, number][]) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), Math.round(fine * 1.6), width, fine)
  const hoop = (radius: number, width: number, y: number) => new THREE.TorusGeometry(radius, width, fine, around).rotateX(Math.PI / 2).translate(0, y, 0)

  // Opens quickly below the throat, then straightens out
  const wall = (t: number) => rt + (r - rt) * (1 - (1 - t) ** 1.9) * (0.86 + 0.14 * t)
  const bell = (gap: number) => Array.from({ length: up + 1 }, (_, i): [number, number] => [wall(1 - i / up) - gap, (h * i) / up])
  const top = h + rt * 1.5
  const skin = spin(bell(0))
  const lining = spin([...bell(0.018), [rt * 1.6, top], [0.001, top]])
  const metalParts: THREE.BufferGeometry[] = [hoop(r - 0.006, 0.02, 0.012), hoop(wall(0.28) + 0.005, 0.016, h * 0.72)]
  const darkParts: THREE.BufferGeometry[] = [spin([[rt + 0.01, h], [rt * 1.8, top], [rt * 1.8, top + 0.35], [0.001, top + 0.35]])]

  if (kind === 'merlin') {
    metalParts.push(hoop(wall(0.6) + 0.005, 0.014, h * 0.4))
    darkParts.push(spin([[r * 0.84, 0.8], [r * 0.95, 0.9], [r * 0.95, 1.05]])) // heat blanket where the bell enters the base
    metalParts.push(pipe(0.055, [0.36, 1.15, 0.36], [0.37, 0.5, 0.37], [0.38, 0.27, 0.38])) // turbine exhaust, in the corner between bells
  } else if (kind === 'merlinVacuum') {
    metalParts.push(hoop(wall(0.7) + 0.005, 0.025, h * 0.3), hoop(wall(0.12) + 0.05, 0.09, h * 0.88))
  } else {
    // Raptor's two pumps stand beside the chamber: no shroud covers them on Raptor 3
    const y = h + 0.1
    metalParts.push(hoop(rt * 1.9, 0.055, y), tube(0.17, 0.75, 0.15, 14).translate(0.3, y + 0.5, 0), tube(0.14, 0.6, 0.13, 14).translate(-0.29, y + 0.45, 0),
      hoop(0.17, 0.03, 0).translate(0.3, y + 0.3, 0), hoop(0.14, 0.03, 0).translate(-0.29, y + 0.3, 0),
      pipe(0.06, [0.3, y + 0.2, 0], [0.3, y - 0.05, 0.12], [0.1, y - 0.02, 0.22]),
      pipe(0.05, [-0.29, y + 0.2, 0], [-0.3, y - 0.05, -0.1], [-0.1, y - 0.02, -0.22]),
      pipe(0.045, [0.3, y + 0.8, 0], [0.05, y + 0.95, 0.12], [-0.29, y + 0.7, 0]))
    darkParts.push(tube(0.1, 1, 0.1, 10).translate(0, y + 0.9, 0)) // mount, runs up into the tank
  }
  return mergeGeometries([skin, lining, mergeGeometries(metalParts), mergeGeometries(darkParts)], true)
}

/** Engines at the given positions, each turned so its plumbing points away from the middle. */
export function addEngines(group: THREE.Group, kind: keyof typeof ENGINES, places: [number, number][], y: number) {
  const { skin, inside, parts } = ENGINES[kind]
  const mesh = new THREE.InstancedMesh(engineShape(kind), [skin, inside, parts, dark], places.length)
  const at = new THREE.Matrix4()
  places.forEach(([x, z], i) => mesh.setMatrixAt(i, at.makeRotationY(-Math.atan2(z, x)).setPosition(x, y, z)))
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  group.add(mesh)
  return mesh
}

/** How far an upper stage's engines swivel to steer it, radians, and how high above the nozzle's end they hang. */
export const SWIVEL = { upper: 5 * deg, ship: 10 * deg }, HINGE = 2.6

/** Engines that swivel, each about its own hinge. `swing` turns them. */
export function addSwivelling(group: THREE.Object3D, kind: keyof typeof ENGINES, places: [number, number][], y: number) {
  for (const [x, z] of places) {
    const hinge = new THREE.Group()
    hinge.name = 'swivel'
    hinge.position.set(x, y + HINGE, z)
    addEngines(hinge, kind, [[0, 0]], -HINGE).rotation.y = -Math.atan2(z, x)
    group.add(hinge)
  }
}
export const swing = (group: THREE.Object3D, angle: number) => { for (const c of group.children) if (c.name === 'swivel') c.rotation.z = angle }

/** The hollow end of a 9 m stage: a rim, the inner wall, and a ribbed plate the Raptors hang from. */
export function engineBay(group: THREE.Group, r: number, y: number, depth: number, spokes: number) {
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
const titanium = new THREE.MeshStandardMaterial({ color: 0x8c857b, roughness: 0.55, metalness: 0.7 })
const bayPlate = new THREE.MeshStandardMaterial({ color: 0x7a7f86, roughness: 0.6, metalness: 0.5 })

/** A real lattice, so light and sky show through. Hinge at the origin, extends along +y. */
type Outline = [number, number][]

/** A grid fin that extends along +y from its hinge: a diagonal lattice inside the outline, with a cross plate and a solid triangle at the root.
 *  The outline starts with the root edge and its two shoulders come next and last. */
function gridFin(outline: Outline, depth: number, pitch: number, thick: number) {
  const bar = ([x0, y0]: [number, number], [x1, y1]: [number, number], w: number) =>
    box(Math.hypot(x1 - x0, y1 - y0) + w, w, depth).rotateZ(Math.atan2(y1 - y0, x1 - x0)).translate((x0 + x1) / 2, (y0 + y1) / 2, 0)
  const parts: THREE.BufferGeometry[] = [bar(outline[outline.length - 1], outline[2], thick * 3)]
  outline.forEach((p, i) => parts.push(bar(p, outline[(i + 1) % outline.length], thick * 3.4)))
  const root = new THREE.Shape([outline[0], outline[1], [0, outline[2][1]]].map(([x, y]) => new THREE.Vector2(x, y)))
  parts.push(new THREE.ExtrudeGeometry(root, { depth: depth * 0.9, bevelEnabled: false }).translate(0, 0, -depth * 0.45))
  const half = outline[2][0], end = Math.max(...outline.map(([, y]) => y))
  for (const slope of [1, -1]) for (let c = -half; c < end + half; c += pitch) {
    const ends: Outline = [] // where the line y = slope x + c crosses the outline
    outline.forEach(([x0, y0], k) => {
      const [x1, y1] = outline[(k + 1) % outline.length]
      const a = y0 - slope * x0 - c, b = y1 - slope * x1 - c
      if (a * b < 0) ends.push([x0 + ((x1 - x0) * a) / (a - b), y0 + ((y1 - y0) * a) / (a - b)])
    })
    if (ends.length === 2) parts.push(bar(ends[0], ends[1], thick))
  }
  return mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p))
}

// Falcon's titanium fin, in metres, measured on photos of Iridium-2 and B1046. The rocket is on its +z side while it is folded, and below it once it is open.
const FIN = { root: 0.35, half: 0.61, shoulder: 0.37, end: 1.56, across: 0.244, along: 0.22, hull: 1.83 }
/** Solid side and tip plates around a diagonal lattice that is thickest along the middle. The edge toward the rocket is scalloped, with a point at each crossing. */
function falconFin() {
  const { root, half, shoulder, end, across, along, hull } = FIN, slope = along / across
  const outer = (x: number, y: number) => -THREE.MathUtils.mapLinear(Math.max(y, shoulder), shoulder, end, 0.2, 0.1) * THREE.MathUtils.smoothstep(y, -0.1, shoulder) * (1 - (Math.abs(x) / half) ** 1.7)
  const inner = (x: number) => 0.09 + hull - Math.sqrt(hull * hull - x * x) // follows the hull it folds against
  /** A plate from one point to another. `way` is the lattice direction that crosses it. */
  const plate = ([x0, y0]: [number, number], [x1, y1]: [number, number], thick: number, dip: number, way = 1) => {
    const long = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(long / 0.02))
    const g = new THREE.BoxGeometry(long, thick, 1, n, 1, 1), p = g.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const k = p.getX(i) / long + 0.5, off = p.getY(i), x = x0 + (x1 - x0) * k, y = y0 + (y1 - y0) * k
      const z = p.getZ(i) < 0 ? outer(x, y) : inner(x) - dip * Math.abs(Math.sin((Math.PI * (y - end + way * slope * (x - half))) / along))
      p.setXYZ(i, x - ((y1 - y0) / long) * off, y + ((x1 - x0) / long) * off, z)
    }
    return g
  }
  const outline: Outline = [[root, 0], [half, shoulder], [half, end], [-half, end], [-half, shoulder], [-root, 0], [0, 0.2]]
  const parts: THREE.BufferGeometry[] = outline.map((p, i) => plate(p, outline[(i + 1) % outline.length], i > 4 ? 0.055 : 0.028, i > 4 ? 0 : 0.045))
  for (const way of [1, -1]) for (let c = end + slope * half; c > -slope * half; c -= along) {
    const ends: Outline = [] // where the line y = c - way slope x crosses the outline
    outline.forEach(([x0, y0], k) => {
      const [x1, y1] = outline[(k + 1) % outline.length]
      const a = y0 + way * slope * x0 - c, b = y1 + way * slope * x1 - c
      if (a * b < 0) ends.push([x0 + ((x1 - x0) * a) / (a - b), y0 + ((y1 - y0) * a) / (a - b)])
    })
    ends.sort((a, b) => a[0] - b[0])
    for (let k = 0; k + 1 < ends.length; k += 2) parts.push(plate(ends[k], ends[k + 1], 0.018, 0.08, -way))
  }
  for (const side of [-1, 1]) {
    parts.push(plate([side * 2 * across, 0.19], [side * 2 * across, end - 5.5 * along], 0.018, 0), plate([side * across, 0.06], [side * across, end - 5.5 * along], 0.018, 0))
    parts.push(tube(0.075, 0.12, 0.075, 20).rotateZ(Math.PI / 2).translate(side * root, 0, 0)) // bearing
  }
  parts.push(box(0.17, 0.2, 0.27).translate(0, 0.21, -0.045), box(0.05, 0.14, 0.07).translate(0, 0.05, 0.02)) // where the arm that opens it takes hold
  return toCreasedNormals(mergeGeometries(parts.map((p) => { const g = p.index ? p.toNonIndexed() : p; g.clearGroups(); return g })), 0.6)
}
const HEAVY_FIN: Outline = [[-0.6, 0], [0.6, 0], [1.75, 1.15], [1.75, 3.1], [0.95, 3.9], [-0.95, 3.9], [-1.75, 3.1], [-1.75, 1.15]]

// Falcon's landing leg, in metres from its hinges, measured on SpaceX's pictures of it folded and open: a tapered shell with a round foot and a low arch between its two arms.
// `hinge` is the height of the hinges, `axis` how far the line through both is from the rocket's centre, `arch` the height of the opening between the arms.
// `panel` is where the sunken panel above the arch comes to a point; from there up the leg is at its deepest.
const LEG = { hinge: 1.55, length: 9.7, open: 2.023, axis: 1.435, arch: 1.9, panel: 3.9, wide: 1.36, deep: 0.68, strutTop: 5.1, strutEnd: 8.2, strutOut: 0.27, stages: 4, stage: 3 }

/** Where the sole is, y metres up the leg. The cut lies flat on the pad when the leg is open. */
const soleAt = (r: number, y: number) => r + 0.3 - LEG.axis + (y - 9.25) / Math.tan(LEG.open)

/** The leg's shell, folded against a hull of radius r: a flat face with slanted sides, hollow behind for the strut. */
function legShell(r: number) {
  const { smoothstep, lerp } = THREE.MathUtils
  const rows = 60, inside = 8
  const halves = [1, -1].map((side) => {
    const points: number[] = [], index: number[] = []
    const ring = 6 + inside
    for (let j = 0; j <= rows + 1; j++) {
      const y = LEG.length * (0.5 - 0.5 * Math.cos((Math.min(j, rows) / rows) * Math.PI)) // closest together at the arch and the round foot
      const tip = Math.max(0, (y - LEG.length) / 0.42 + 1)
      const edge = lerp(LEG.wide, 0.42, Math.min(1, y / 9.28)) * Math.sqrt(Math.max(0.01, 1 - tip * tip))
      const gap = Math.sqrt(Math.max(0, 1 - (y / LEG.arch) ** 2)) * (LEG.wide - 0.2)
      const face = edge * lerp(0.88, 0.6, Math.min(1, y / LEG.panel))
      const sunk = Math.max(gap, Math.min(face - 0.06, (edge * (LEG.panel - y)) / 1.9)) // half the panel's width
      const hull = (z: number) => Math.sqrt((r + 0.02) ** 2 - z * z) - LEG.axis
      const front = r + lerp(0.05, LEG.deep, Math.min(1, y / 4.4)) - LEG.axis, rim = hull(edge) + 0.2
      const outer = (z: number) => Math.min(z < face ? front : lerp(front, rim, (z - face) / (edge - face)), soleAt(r, y))
      const hollow = smoothstep(y, 2.3, 3) * (1 - smoothstep(y, 8.45, 8.7))
      const back = (z: number) => lerp(hull(z), Math.max(hull(z), outer(z) - 0.08), hollow)
      const zs = [gap, sunk, Math.max(gap, Math.min(face, sunk + 0.06)), Math.max(gap, face), edge, edge], dip = 0.12 * Math.max(0, Math.min(1, (LEG.panel - y) * 2))
      for (let i = 0; i < ring; i++) {
        const z = i < 6 ? zs[i] : lerp(edge - 0.07 * hollow, gap, (i - 6) / (inside - 1))
        points.push(i === 5 ? hull(z) : i < 5 && j <= rows ? outer(z) - (i < 2 ? dip : 0) : back(z), y, side * z) // the extra last row closes the tip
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
  swivel: number // radians the engines are swivelled, in flight on the upper stage's own engines
  pose(s: State, dt: number): void
}

interface Flap { mesh: THREE.Object3D; side: number; end: number }
interface Ship { flaps: Flap[]; door: THREE.Object3D; load: THREE.Object3D }

export const WIND_DOWN = 2 // per second: how fast flame, glow and sound fade after touchdown

/** The slot the satellites leave through, on the side without tiles. Measured from photos of Ship 39. */
export const SLOT = { y: 35.75, height: 1, half: 0.98 } // half: half its width, radians around the hull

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
export const SHIP_EXIT = 0.25 // height of the ship's inner nozzle exits

const plain = new THREE.MeshStandardMaterial({ color: 0xb2b6bb, roughness: 0.45, metalness: 0.9 })
const TILE_SPAN = 8 // metres of heat shield one texture covers
const turned = (degrees: number) => (degrees * Math.PI) / 180

/** Black hexagonal tiles, 25 cm across, with thin pale gaps. */
const hexTiles = () => {
  const map = canvasTexture(1024, 1024, (c) => {
    c.fillStyle = '#75736f' // the gaps
    c.fillRect(0, 0, 1024, 1024)
    const row = 1024 / 36
    for (let y = 0; y <= 36; y++) for (let x = 0; x <= 32; x++) {
      const g = 26 + ((x % 32) * 37 + (y % 36) * 61 + (x % 32) * (y % 36) * 13) % 6 // repeats at the edges
      c.fillStyle = `rgb(${g},${g},${g})`
      c.beginPath()
      for (let k = 0; k < 6; k++) c.lineTo(x * 32 + (y % 2) * 16 + Math.sin((k * Math.PI) / 3) * 17.5, y * row + Math.cos((k * Math.PI) / 3) * 18)
      c.fill()
    }
  })
  map.wrapT = THREE.RepeatWrapping
  return new THREE.MeshStandardMaterial({ map, roughness: 0.72, metalness: 0.05 })
}

const NOSE = 38, CAP = 51.568 // the tip above CAP is part of a ball, 1 m in radius. The plasma in effects.ts has the same shape
/** Radius of the ship's hull at a height. */
const shipRadius = (y: number) => (y < NOSE ? VEHICLES.ship.radius : y > CAP ? Math.sqrt(Math.max(0, 1 - (y - 51) ** 2)) : VEHICLES.ship.radius * (1 - ((y - NOSE) / 14.513) ** 2) ** 0.82)
export function shipHull(from: number, to: number, grow = 0): [number, number][] {
  const heights = from < NOSE ? [from] : []
  const start = Math.max(from, NOSE), n = Math.ceil((to - start) * 1.7) + 2
  for (let i = 0; i <= n; i++) heights.push(start + (to - start) * (1 - (1 - i / n) ** 1.5)) // closer together at the tip
  return heights.map((y) => [Math.max(0.001, shipRadius(y) + grow * Math.min(1, shipRadius(y))), y])
}

/** The cones on the steel side that catch the other ship's struts for refuelling in orbit: degrees from its centre line, height. */
export const DROGUES = [[40, 34.5], [24, 2.55]]

/** The upper stage, from photos of the V3 ships: +x is the tiled side, -x faces the tower. Heights are metres above the skirt. */
export function buildShip(group: THREE.Group, r: number, L: number): Ship {
  const flaps: Flap[] = []
  const ship = steel(21)
  const tiles = hexTiles()
  const at = shipRadius, hull = shipHull
  // Tiles over a part of the hull, reaching `half` degrees to each side of the middle of the belly.
  // They shrink with the hull in both directions, so they stay regular, and have their true size halfway up the part.
  const shielded = (from: number, to: number, half: number) => {
    const points = hull(from, to, 0.07)
    const g = new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), Math.ceil(half / 4.5), turned(90 - half), turned(2 * half))
    const uv = g.getAttribute('uv')
    const size = Math.sqrt(at(from) * at(to))
    let run = from
    const along = points.map(([x, y], i) => (run += i ? (Math.hypot(x - points[i - 1][0], y - points[i - 1][1]) * size * 2) / (x + points[i - 1][0]) : 0))
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ((uv.getX(i) - 0.5) * turned(2 * half) * size) / TILE_SPAN, along[i % points.length] / TILE_SPAN)
    return g
  }
  const cap = () => {
    const edge = Math.asin(at(CAP)), points = Array.from({ length: 9 }, (_, i) => edge * (1 - i / 8))
    const g = new THREE.LatheGeometry(points.map((a) => new THREE.Vector2(Math.max(0.001, Math.sin(a) * 1.07), 51 + Math.cos(a))), 80)
    const uv = g.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) {
      const away = points[i % 9] / TILE_SPAN, around = uv.getX(i) * Math.PI * 2 // spread out flat from the tip
      uv.setXY(i, Math.sin(around) * away, Math.cos(around) * away)
    }
    return g
  }
  // A piece of the hull, with the steel running on from one piece to the next
  const barrel = (from: number, to: number, start = 0, turn = Math.PI * 2, radius = r) => {
    const g = new THREE.CylinderGeometry(radius, radius, to - from, Math.ceil(turn * 10.2), 1, true, start, turn).translate(0, (from + to) / 2, 0)
    const uv = g.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (start + uv.getX(i) * turn) / (Math.PI * 2), (from + uv.getY(i) * (to - from)) / 38)
    return g
  }
  const low = SLOT.y - SLOT.height / 2, high = SLOT.y + SLOT.height / 2, west = Math.PI * 1.5
  add(group, mergeGeometries([barrel(0, low), barrel(high, NOSE), barrel(low, high, west + SLOT.half, Math.PI * 2 - 2 * SLOT.half)]), ship, 0, L)
  add(group, new THREE.CylinderGeometry(r - 0.12, r - 0.12, 3, 48), bayInside, 0, L + SLOT.y)
  const door = add(group, barrel(low - 0.05, high + 0.05, west - SLOT.half - 0.03, 2 * SLOT.half + 0.06, r - 0.05), ship, 0, L)
  const load = add(group, satelliteBody, satelliteSkin, 0, L + SLOT.y) // the next satellite
  load.visible = false
  add(group, lathe(hull(NOSE, 51)), ship, 0, L) // tiles cover the tip
  // The tiles reach past the sides, further round on the nose, and cover the whole tip
  const rings = [39.45, 44, 46.4, 48, 49.2, 50.1, 50.9] // fewer tiles go around each ring than the one below
  add(group, mergeGeometries([shielded(0.1, 39.5, 105), ...rings.slice(1).map((y, i) => shielded(rings[i], y, 128)), shielded(50.85, CAP, 180), cap()]), tiles, 0, L)
  const layout = engineLayout('ship')
  engineBay(group, r, L, 3.4, 12)
  addSwivelling(group, 'raptor', layout.slice(0, 3), L + SHIP_EXIT)
  addEngines(group, 'raptorVacuum', layout.slice(3), L + 0.05)

  /** A flap from its outline, hinged along the y axis. It gets thinner outwards when `tip` is below 1. */
  const flap = (outline: [number, number][], thick: number, tip: number, reach: number) => {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)))
    const g = new THREE.ExtrudeGeometry(shape, { depth: thick - 0.24, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 2 }).translate(0, 0, 0.12 - thick / 2)
    const p = g.getAttribute('position'), uv = g.getAttribute('uv')
    for (let i = 0; i < p.count; i++) {
      p.setZ(i, p.getZ(i) * (1 - (1 - tip) * Math.min(1, Math.max(0, p.getX(i) / reach))))
      uv.setXY(i, uv.getX(i) / TILE_SPAN, uv.getY(i) / TILE_SPAN)
    }
    g.computeVertexNormals()
    return g
  }
  const aftShape = flap([[0, 0], [4, 0], [4, 7.4], [0, 13.8]], 0.7, 0.5, 4)
  const foreOutline: [number, number][] = [[0, 0], [3.3, -2.07], [3.94, -0.18], [0, 5.6]]
  const foreShape = flap(foreOutline, 0.36, 1, 4)
  const foreBack = new THREE.ShapeGeometry(new THREE.Shape(foreOutline.map(([x, y]) => new THREE.Vector2(x, y))))
  const fixed: THREE.BufferGeometry[] = [] // tiled parts that do not move
  for (const side of [-1, 1]) {
    const aft = add(group, aftShape, tiles, 0, L + 1.2, side * (r - 0.1))
    // The strip that covers the aft hinge, with a pointed cap
    fixed.push(tube(0.42, 13.9, 0.42, 12).translate(0, 8.15, side * (r - 0.05)), tube(0.42, 1.7, 0.02, 12).rotateX(-side * 0.12).translate(0, 15.9, side * (r - 0.12)))
    // The forward hinge leans in with the nose, a little towards the tower
    const spot = (y: number, radius: number) => new THREE.Vector3(Math.cos(turned(98)) * radius, y, side * Math.sin(turned(98)) * radius)
    const foot = spot(43.3, at(43.3) - 0.15)
    const up = spot(48.6, at(48.6) - 0.15).sub(foot).normalize()
    const out = spot(0, 1).addScaledVector(up, -up.dot(spot(0, 1))).normalize()
    const shoulder = new THREE.Group()
    shoulder.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(out, up, out.clone().cross(up)))
    shoulder.position.copy(foot).setY(L + foot.y)
    const swing = new THREE.Group()
    swing.rotation.y = side * 1.07 // at rest the flap points 14 degrees towards the tower
    shoulder.add(swing)
    group.add(shoulder)
    const fore = add(swing, foreShape, tiles)
    add(fore, side > 0 ? foreBack : foreBack.clone().scale(1, 1, -1), foreSteel, 0, 0, side * 0.19) // bare steel on the side away from the heat
    flaps.push({ mesh: aft, side, end: 1 }, { mesh: fore, side, end: -1 })
    // Catch pin: a tiled wedge with a steel pad under it
    const wedge = new THREE.Shape([[-0.4, 39], [0.44, 39], [0.44, 39.15], [0, 39.9], [-0.4, 39.9]].map(([x, y]) => new THREE.Vector2(x, y)))
    const pin = new THREE.ExtrudeGeometry(wedge, { depth: 0.8, bevelEnabled: false }).translate(r, 0, -0.4).rotateY(-side * Math.PI / 2)
    fixed.push(pin)
    add(group, box(0.33, 0.1, 0.4), metal, 0, L + 38.95, side * (r + 0.24))
  }
  const solid = mergeGeometries(fixed.map((g) => g.index ? g.toNonIndexed() : g))
  const uv = solid.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.3, uv.getY(i) * 0.3)
  add(group, solid, tiles, 0, L)

  // The steel side: everything sits at an angle from its centre line
  const lee = (g: THREE.BufferGeometry, degrees: number, y: number, radius = r) => g.translate(-radius, y, 0).rotateY(turned(degrees))
  const shiny: THREE.BufferGeometry[] = [], black: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    shiny.push(lee(box(0.36, 32.6, 0.62), side * 15, 18.7), lee(box(0.5, 1.5, 0.75), side * 13.5, 3.1)) // raceway, and the vent hood at its foot
    for (let i = 0; i < 20; i++) black.push(lee(box(0.38, 0.05, 0.64), side * 15, 4.8 + i * 1.55)) // seams of its covers
    black.push(lee(box(0.1, 0.75, 0.75), side * 32, 41, at(41) - 0.02)) // Starlink antenna
    black.push(lee(box(0.16, 0.87, 0.3), side * 2.2, 3.05)) // fuelling plate
    for (const [angle, y] of DROGUES) {
      const port = (g: THREE.BufferGeometry, off: number) => g.rotateZ(Math.PI / 2).translate(-off, 0, 0)
      shiny.push(lee(port(new THREE.CylinderGeometry(0.4, 0.4, 0.7, 20, 1, true), 0.1), side * angle, y), lee(port(new THREE.TorusGeometry(0.36, 0.05, 6, 20).rotateX(Math.PI / 2), 0.45), side * angle, y))
      black.push(lee(port(new THREE.ConeGeometry(0.34, 0.5, 20, 1).rotateX(Math.PI), 0.18), side * angle, y))
    }
  }
  for (let a = -52; a <= 52; a += 4) for (const y of [32.8, 6]) if (Math.abs(Math.abs(a) - 15) > 4) black.push(lee(box(0.05, 0.9, 0.12), a, y)) // vents
  add(group, mergeGeometries(shiny), plain, 0, L)
  add(group, mergeGeometries(black), dark, 0, L)
  addNozzles(group, turners('ship').flat(), MOUTH.ship, L)
  return { flaps, door, load }
}
const foreSteel = new THREE.MeshStandardMaterial({ color: 0xb2b6bb, roughness: 0.45, metalness: 0.9, side: THREE.DoubleSide })

const FIN_TURN = 0.45 // radians, the furthest a grid fin turns

/** What flies on top of the stack instead of the usual ship or fairing. */
export type Top = 'moon' | 'crew' | 'cargo'

/** A small thruster: where it sits on the hull, and the way its gas goes. */
export interface Place { at: THREE.Vector3; way: THREE.Vector3 }

const POD = 39.3 // Falcon's two thruster boxes, on the tank just under the grid fins

/** Radius of a thruster's nozzle, m. The models and the gas share it. */
export const MOUTH: Record<VehicleId, number> = { falcon: 0.13, upper: 0.09, starship: 0.45, ship: 0.3, hls: 0.25, dragon: 0.07 }

/** Draws the nozzles: openings level with the hull, each in a thin metal ring. `L` is how high the rocket stands on the one below. */
export function addNozzles(group: THREE.Object3D, places: Place[], m: number, L = 0) {
  const aim = (part: THREE.BufferGeometry, { at, way }: Place) =>
    part.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize())).translate(at.x, at.y, at.z)
  add(group, mergeGeometries(places.map((p) => aim(lathe([[m * 1.12, -m * 0.2], [m * 1.12, m * 0.04], [m, m * 0.07], [m * 0.95, 0]]), p))), metal, 0, L)
  add(group, mergeGeometries(places.map((p) => aim(tube(m, m * 0.1, m, 24), p))), dark, 0, L)
}

/** The thrusters that turn a rocket clockwise, and those that turn it back. */
export function turners(id: VehicleId): Place[][] {
  if (id === 'dragon') return turning()
  const { radius: r, length: L } = VEHICLES[id]
  if (id === 'hls') {
    const { east, west } = pushers(r)
    return [[east[1], west[0]], [west[1], east[0]]] // one at the top and one at the foot, on opposite sides
  }
  const spot = (x: number, y: number, z: number, wx: number, wz: number) => ({ at: new THREE.Vector3(x, y, z), way: new THREE.Vector3(wx, 0, wz) })
  // Starship: the round ports seen on the steel side of ship 39, four under the payload bay and two low on the tank. The top ones turn it one way, the low ones the other.
  if (id === 'ship') return [[31.3, 31, 44], [9, 44]].map(([y, ...angles]) => angles.flatMap((a) => [-a, a]).map((a) => {
    const x = -Math.cos(a * deg), z = Math.sin(a * deg)
    return spot(x * r, y, z * r, x, z)
  }))
  // Super Heavy: big vents at the top, a quarter turn apart. Two of the four point along the way it turns.
  if (id === 'starship') return [-1, 1].map((k) => [spot(k * r, L - 4.5, 0, k, 0)])
  // Falcon: a box on the front and one on the back, each with a nozzle to the left and one to the right.
  // The upper stage has them at its engine end, below its centre of mass, so they blow the other way.
  return [-1, 1].map((k) => [-1, 1].map((side) => id === 'upper' ? spot(-k * 0.23, 2.7, side * 1.45, -k, 0) : spot(side * 0.25 + k * 0.42, POD, side * (r + 0.2), k * 0.97, side * 0.24)))
}

export function buildRocket(id: VehicleId, load?: Top): Rocket {
  if (id === 'upper' || id === 'dragon') return buildDragonRocket(id, load === 'cargo')
  const v = VEHICLES[id]
  const booster = new THREE.Group()
  const upper = new THREE.Group()
  const L = v.length
  const r = v.radius
  const fins: { turn: THREE.Object3D; hinge: THREE.Object3D; angle: number }[] = []
  const legs: { hinge: THREE.Object3D; strut: THREE.Object3D }[] = []
  let flaps: Flap[] = []
  let ship: Ship | null = null
  let stand: ((open: number, landed: number) => void) | null = null // the lander's legs and elevator
  let landedFor = 0 // seconds
  let spread = 0 // how far the ship's flaps are out, 0 to 1
  let finTurn = 0
  let deploy = 0
  let lean = 1 // share of the tilt left after touchdown, as the rocket settles onto its legs
  let burn = 0 // engine glow, fades with the flame after touchdown

  const layout = engineLayout(id)
  const small = id === 'falcon', dragon = small && load !== undefined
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
  if (id !== 'ship' && id !== 'hls') addEngines(booster, small ? 'merlin' : 'raptor', layout, 0)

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

  const finY = small ? F9.joint + 0.9 : 65.35
  const fin = small ? falconFin() : gridFin(HEAVY_FIN, 0.5, 0.4375, 0.035)
  fin.rotateY(Math.PI / 2)
  const finAngles = id === 'ship' || id === 'hls' ? [] : small ? [1, 3, 5, 7].map((k) => (k * Math.PI) / 4) : [Math.PI / 2, 0, -Math.PI / 2]
  for (const angle of finAngles) {
    const pivot = mount(angle, finY, r + 0.15)
    const turn = new THREE.Group()
    pivot.add(turn)
    if (small) add(turn, mergeGeometries([ // round plate that turns with the fin, and a block for each bearing
      tube(0.4, 0.12, 0.44, 40).rotateZ(-Math.PI / 2).translate(-0.12, 0, 0), box(0.02, 0.24, 0.12).translate(-0.05, 0.02, 0),
      ...[-0.45, 0.45].map((z) => box(0.34, 0.2, 0.07).translate(-0.09, -0.08, z)), tube(0.05, 0.98, 0.05, 16).rotateX(Math.PI / 2).translate(0, -0.1, 0),
    ].map((g) => g.index ? g.toNonIndexed() : g)), dark)
    else add(pivot, tube(0.6, 0.4, 0.6, 24).rotateZ(Math.PI / 2), metal) // round bearing
    const hinge = new THREE.Group()
    add(hinge, fin, small ? titanium : dark, 0, small ? 0 : 0.2, 0)
    hinge.rotation.z = small ? -Math.PI : -Math.PI / 2 // Falcon's hang down until the stages part, Super Heavy's never fold
    if (small) hinge.position.y = -0.1
    turn.add(hinge)
    fins.push({ turn, hinge, angle })
    if (!small && angle) add(pivot, mergeGeometries([box(0.3, 0.3, 0.35).translate(0, 0.12, 0), box(0.5, 0.12, 1)]), metal, 0.45, -0.46) // catch pin: the arms take the weight here
  }

  if (small) {
    const hull = new THREE.MeshStandardMaterial({ map: flown(), roughness: 0.5, metalness: 0.05 })
    add(booster, new THREE.CylinderGeometry(r, r, F9.joint - F9.skirt, 64, 1, true), hull, 0, (F9.joint + F9.skirt) / 2)
    const marks = new THREE.MeshStandardMaterial({ map: lettering(), transparent: true, opacity: 0.92, roughness: 0.5, depthWrite: false })
    for (const angle of [Math.PI / 2, -Math.PI / 2]) add(booster, new THREE.CylinderGeometry(r + 0.012, r + 0.012, 19, 20, 1, true, angle - MARKS.middle / r, MARKS.wide / r), marks, 0, 29.4).castShadow = false
    // Open interstage: the upper engine sits inside it, over the dome of the tank
    add(booster, lathe([[r + 0.03, F9.joint], [r + 0.03, L], [r - 0.08, L], [r - 0.08, F9.joint]]), dark)
    add(booster, lathe(nose(r - 0.08, F9.joint, 1)), metal)
    add(booster, lathe([[r + 0.12, 1], [r + 0.04, 1.8], [r + 0.02, F9.skirt]]), dark)
    // Raceway with its wider covers, and the three pushers that part the stages
    const covers = [[0.45, 40, 0], [0.62, 4.6, 0, 39.3], [0.55, 2, 0.35, 16.4], [0.65, 1.6, 0, 12.6], [0.6, 1.5, 0, 8.6]]
      .map(([w, h, x, y = 21.8]) => box(w, h, w > 0.5 ? 0.5 : 0.44).translate(x, y, r - 0.02))
    const pushers = (y: number, tall: number) => [0, 1, 2].map((i) => new THREE.SphereGeometry(1, 12, 8).scale(0.28, tall, 0.2).translate(0, y, r).rotateY((i * Math.PI * 2) / 3))
    add(booster, mergeGeometries([...covers, ...pushers(L - 1, 0.95)]), dark)
    // The thruster boxes, beside the raceway: four slanted sides and a flat face, as in SpaceX's pictures
    const cover = new THREE.CylinderGeometry(0.49, Math.SQRT1_2, 0.62, 4, 1).toNonIndexed().rotateY(Math.PI / 4).scale(1.05, 1, 1.7).rotateX(Math.PI / 2).translate(0.25, POD, r + 0.11)
    cover.computeVertexNormals()
    add(booster, mergeGeometries([cover, cover.clone().rotateY(Math.PI)]), dark)
    addNozzles(booster, [...turners(id).flat(), ...[-1, 1].flatMap((side) => [ // each box also has one that points out and one that points down
      { at: new THREE.Vector3(side * 0.25, POD, side * (r + 0.42)), way: new THREE.Vector3(0, 0, side) }, { at: new THREE.Vector3(side * 0.25, POD - 0.68, side * (r + 0.2)), way: new THREE.Vector3(0, -0.94, side * 0.34) },
    ])], MOUTH.falcon)
    // Base heat shield: a plate with an opening and a bay for each engine
    const plate = new THREE.Shape().absarc(0, 0, r + 0.12, 0, Math.PI * 2)
    plate.holes.push(...layout.map(([x, z]) => new THREE.Path().absarc(x, -z, 0.43, 0, Math.PI * 2)))
    add(booster, new THREE.ShapeGeometry(plate, 32).rotateX(-Math.PI / 2), shield, 0, 1)
    const base: THREE.BufferGeometry[] = [new THREE.TorusGeometry(r - 0.02, 0.05, 8, 64).rotateX(Math.PI / 2), new THREE.TorusGeometry(0.64, 0.025, 8, 48).rotateX(Math.PI / 2)]
    for (let i = 0; i < 8; i++) base.push(box(r - 0.68, 0.09, 0.035).translate((r + 0.64) / 2, 0, 0).rotateY(((i + 0.5) / 8) * Math.PI * 2))
    add(booster, mergeGeometries(base), metal, 0, 0.98)
    const leg = new THREE.MeshStandardMaterial({ color: 0x27292c, roughness: 0.5, metalness: 0.2 })
    const shell = legShell(r), strutX = r - LEG.axis + LEG.strutOut
    // On the leg: the stud under the sole, and the pin that holds the strut
    const fittings = mergeGeometries([
      new THREE.SphereGeometry(0.16, 16, 8).scale(0.4, 1, 1).rotateZ(LEG.open - Math.PI / 2).translate(soleAt(r, 9.25) - 0.02, 9.25, 0),
      tube(0.13, 0.5, 0.13, 12).rotateX(Math.PI / 2).translate(strutX, LEG.strutEnd, 0),
      ...[-1, 1].map((side) => new THREE.TorusGeometry(0.11, 0.02, 6, 20).rotateY(Math.PI / 2).translate(r + LEG.deep - LEG.axis, 4.8, side * 0.42)), // jacking points
    ])
    const stages = Array.from({ length: LEG.stages }, (_, k) => {
      const w = 0.21 - k * 0.028
      return mergeGeometries([tube(w, LEG.stage, w, 14).translate(0, LEG.stage / 2, 0), tube(w + 0.015, 0.12, w + 0.015, 14).translate(0, LEG.stage - 0.06, 0)]) // with its collar
    })
    const fixed: THREE.BufferGeometry[] = [] // stays on the hull when the legs open
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4
      const pivot = mount(angle, LEG.hinge, LEG.axis)
      const hinge = new THREE.Group()
      add(hinge, shell, leg)
      add(hinge, fittings, dark)
      pivot.add(hinge)
      fixed.push(...[
        ...[-1, 1].map((side) => tube(0.13, 0.34, 0.13, 12).rotateX(Math.PI / 2).translate(LEG.axis + 0.05, LEG.hinge, side * (LEG.wide - 0.12))), // hinge pins
        box(0.36, 0.3, 0.3).translate(r + 0.04, LEG.hinge + LEG.strutTop, 0), // strut mount
        new THREE.SphereGeometry(1, 20, 12).scale(0.13, 0.55, 0.6).translate(r, LEG.hinge + 1.3, 0), // blister over the hinges
      ].map((g) => g.rotateY(-angle)))

      // Telescoping strut: thickest at the hull, each stage slides out of the one above
      const strut = new THREE.Group()
      strut.position.set(strutX, LEG.strutTop, 0)
      for (const stage of stages) add(strut, stage, leg)
      pivot.add(strut)
      legs.push({ hinge, strut })
    }
    add(booster, mergeGeometries(fixed), leg)

    const clean = new THREE.MeshStandardMaterial({ map: white(), roughness: 0.38, metalness: 0.05 })
    const paint = new THREE.MeshStandardMaterial({ color: 0xe4e6e7, roughness: 0.42, metalness: 0.03 })
    if (dragon) {
      buildStage(upper, upperBase(id), load !== 'cargo')
      buildDragon(upper, upperBase(id) + ON_TOP, load === 'cargo')(null, 0)
    } else {
      const tank = 9.4, wide = 2.6 // the visible part of the upper stage, and the fairing's radius
      add(upper, tube(r, tank), clean, 0, L + tank / 2)
      addEngines(upper, 'merlinVacuum', [[0, 0]], L - 3)
      // Fairing, 13.1 m, traced from the picture on SpaceX's Falcon 9 page: a cone, a straight part and a pointed nose with a round tip
      const curve = [[wide, 7.6], [wide, 7.97], [2.58, 8.36], [2.55, 8.75], [2.42, 9.54], [2.2, 10.32], [1.87, 11.11], [1.39, 11.89], [0.77, 12.67], [0.5, 12.9], [0.26, 13.04], [0.001, 13.1]]
      const side: Outline = [[r, 0], [2.52, 1.16], [2.58, 1.28], [wide, 1.44], ...new THREE.CatmullRomCurve3(curve.map(([x, y]) => new THREE.Vector3(x, y, 0))).getPoints(48).map(({ x, y }): [number, number] => [Math.max(0.001, x), y])]
      const seam = side.map(([x, y]) => new THREE.Vector2(x + 0.006, y))
      const around = (geometry: THREE.BufferGeometry, up: number, degrees: number, out = wide) => geometry.translate(0, up, out).rotateY(degrees * deg) // from the raceway's side
      // Latches over the seam between the halves: height, distance from the axis, slope of the wall
      const latches = [[1.25, 2.55, 0.3], [3.75, wide, 0], [5.95, wide, 0], [7.9, wide, 0], [9.6, 2.4, -0.27], [11.2, 1.82, -0.54]]
        .flatMap(([up, out, lean]) => [90, -90].map((a) => around(new THREE.SphereGeometry(1, 16, 10).scale(0.32, 0.32, 0.03).rotateX(lean), up, a, out)))
      const blocks = [70, 25, -25, -70, 110, 155, -155, -110].map((a) => around(box(0.31, 0.3, 0.14).rotateX(0.2), 2.4, a))
      add(upper, mergeGeometries([lathe(side), ...latches, ...blocks]), paint, 0, L + tank)
      const door = new THREE.CatmullRomCurve3(Array.from({ length: 24 }, (_, i) => new THREE.Vector3(0, 2.12 + 0.41 * Math.sin(i * 15 * deg), wide + 0.002).applyAxisAngle(new THREE.Vector3(0, 1, 0), 47 * deg + (0.41 / wide) * Math.cos(i * 15 * deg))), true)
      add(upper, mergeGeometries([...[90, -90].map((a) => new THREE.LatheGeometry(seam, 1, a * deg - 0.005, 0.01)), new THREE.TubeGeometry(door, 48, 0.008, 4, true)]), bayPlate, 0, L + tank)
      add(upper, mergeGeometries([...[3, 3.36].map((up) => around(new THREE.CircleGeometry(0.1, 20), up, 13, wide + 0.008)), new THREE.TorusGeometry(r + 0.01, 0.035, 6, 64).rotateX(Math.PI / 2)]), dark, 0, L + tank)
      add(upper, mergeGeometries(pushers(0.1, 0.75)), paint, 0, L)
    }
  } else if (id === 'hls') {
    stand = buildLander(booster, r, 0)
  } else if (id === 'ship') {
    ship = buildShip(booster, r, 0)
    flaps = ship.flaps
  } else {
    const hull = steel(36)
    const top = L - 3.4, foot = 2.75 // the tank ends at the top, the open hot-staging truss stands on it. The engines hang below the foot.
    add(booster, new THREE.CylinderGeometry(r, r, top - foot, 64, 1, true), hull, 0, (top + foot) / 2)
    // Black skirt with its pipes, and the plate all 33 engines push on
    add(booster, new THREE.CylinderGeometry(r + 0.02, r + 0.02, 2.2, 64, 1, true), dark, 0, foot + 1.1)
    add(booster, new THREE.CircleGeometry(r, 64).rotateX(Math.PI / 2), bayPlate, 0, foot)
    const pipes = [3.5, 3.8, 4.15, 4.45, 4.8].map((y, i) => new THREE.TorusGeometry(r + 0.06, i % 2 ? 0.07 : 0.045, 6, 64).rotateX(Math.PI / 2).translate(0, y, 0))
    add(booster, mergeGeometries(pipes), metal)
    const collars = layout.slice(13).flatMap(([x, z]) => {
      const a = -Math.atan2(z, x)
      return [tube(0.3, 0.3, 0.3, 14).translate(4.4, foot - 0.1, 0).rotateY(a), box(0.4, 0.6, 0.56).translate(r, foot + 0.28, 0).rotateY(a)]
    })
    add(booster, mergeGeometries(collars), dark)
    add(booster, lathe(nose(r - 0.1, top, 1.5)), metal)
    const vents = turners(id).flat()
    addNozzles(booster, [...vents, ...vents.map(({ at, way }) => ({ at: new THREE.Vector3(at.z, at.y, at.x), way: new THREE.Vector3(way.z, 0, way.x) }))], MOUTH.starship)
    // Truss: 20 brackets on the tank, a pair of struts from each to the ring above
    const ringAt = (degrees: number, y: number) => new THREE.Vector3(Math.cos(turned(degrees)) * (r - 0.15), y, Math.sin(turned(degrees)) * (r - 0.15))
    const struts = Array.from({ length: 20 }, (_, i) => i * 18).flatMap((a) => [-1, 1].map((side) => {
      const from = ringAt(a, top + 0.1), to = ringAt(a + side * 6.5, L - 0.2)
      const way = to.clone().sub(from)
      return new THREE.CylinderGeometry(0.11, 0.11, way.length(), 10, 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize())).translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2)
    }))
    add(booster, mergeGeometries([...struts, new THREE.TorusGeometry(r - 0.15, 0.15, 8, 72).rotateX(Math.PI / 2).translate(0, L - 0.15, 0)]), metal)
    add(booster, mergeGeometries(Array.from({ length: 20 }, (_, i) => box(0.2, 0.6, 0.28).translate(r, top - 0.2, 0).rotateY(turned(i * 18)))), dark)
    // Chines: a tall pair beside the raceway on the tower side, a short pair on the other
    const chine = (height: number) => {
      const side = new THREE.Shape([[-0.2, 4.95], [0, 4.95], [1.35, 6.3], [1.35, height - 2.2], [0, height], [-0.2, height]].map(([x, y]) => new THREE.Vector2(x, y)))
      return new THREE.ExtrudeGeometry(side, { depth: 1.1, bevelEnabled: false }).translate(r, 0, -0.55)
    }
    const lines: THREE.BufferGeometry[] = [[160, 36.8], [200, 36.8], [59, 28.8], [301, 28.8]].map(([a, height]) => chine(height).rotateY(-turned(a)))
    lines.push(box(0.4, 31.5, 0.7).translate(-r, 52.2, 0).toNonIndexed()) // raceway
    add(booster, mergeGeometries(lines), plain)

    if (load === 'moon') buildLander(upper, r, L)(0, 0)
    else flaps = buildShip(upper, r, L).flaps
  }

  const glowColor = new THREE.Color(small ? 0xffc27a : 0xd9c8ff)
  const place = (group: THREE.Group, x: number, y: number, tilt: number) => {
    group.position.set(x - Math.sin(tilt) * v.ref, y - Math.cos(tilt) * v.ref, 0)
    group.rotation.z = -tilt
  }

  return {
    id, booster, upper,
    stackLength: dragon ? L + 17.7 : small ? L + 22.5 : L + 52,
    upperNozzle: { y: small ? L - 3 : L, r: small ? 1.3 : 3.2 },
    swivel: 0,
    finTips: finAngles.map((a) => new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(r + (small ? 2.1 : 4.2)).setY(finY)),
    pose(s, dt) {
      const landed = ((small && s.phase === 'landing') || s.phase === 'touchdown') && s.result?.ok
      lean = landed ? lean * Math.exp(-dt * 3) : 1
      place(booster, s.x, s.y, s.tilt * lean)
      if (s.upper) place(upper, s.upper.x, s.upper.y, s.upper.tilt)
      else place(upper, s.x, s.y, s.tilt)

      upperGlow.color.copy(glowColor).multiplyScalar(upperPower(s) * 4)
      upperGlows.visible = upperPower(s) > 0.02
      const power = burn = s.result ? burn * Math.exp(-dt * WIND_DOWN) : s.power
      glowMaterial.color.copy(glowColor).multiplyScalar(power * 4 + 0.02)
      if (id === 'ship' || id === 'hls') swing(booster, (this.swivel += (s.gimbal * SWIVEL.ship - this.swivel) * (1 - Math.exp(-dt * 6))))
      layout.forEach(([x, z], i) => {
        const k = i < s.engines && power > 0.02 ? 1 : 0.0001
        glows.setMatrixAt(i, at.makeScale(k, k, k).setPosition(x + (i < 3 ? HINGE * Math.sin(this.swivel) : 0), (id === 'ship' || id === 'hls' ? SHIP_EXIT : 0) + 0.06, z))
      })
      glows.instanceMatrix.needsUpdate = true

      // Folded back on the way up and for the catch, spread and working during the fall.
      if (ship) {
        ship.door.position.y = -1.65 * s.door // slides down inside the hull
        ship.load.visible = s.door > 0 && s.sats > 0 && s.sinceRelease > 1.6
      }
      const falling = s.id === 'ship' && !s.on && !s.result && !inOrbit(s) && s.phase !== 'climb'
      spread = dt === 0 ? +falling : spread + (+falling - spread) * (1 - Math.exp(-dt * 3))
      for (const { mesh, side, end } of flaps)
        mesh.rotation.y = -side * (Math.PI / 2 - 0.25 + (s.id === 'ship' ? THREE.MathUtils.lerp(0.9, 0.05 + Math.max(-0.4, Math.min(0.4, end * s.spin * 2.5)), spread) : 0))

      const out = small && !s.upper ? 2 : 1
      const follow = 1 - Math.exp(-dt * 9)
      finTurn += ((s.result ? 0 : s.fins * FIN_TURN) - finTurn) * follow // eased twice, so quick corrections don't make the fins buzz
      for (const { turn, hinge, angle } of fins) {
        hinge.rotation.z += (-out * (Math.PI / 2) - hinge.rotation.z) * Math.min(1, dt * 1.5)
        // Each fin turns about its own arm. Together they push the top sideways without rolling the rocket.
        turn.rotation.x += (Math.sin(angle) * finTurn - turn.rotation.x) * follow
      }

      const down = (s.upper && s.phase === 'landing' && s.y < 700) || (s.phase === 'touchdown' && s.y < 1200) ? 1 : 0
      deploy = dt === 0 || s.t === 0 ? down : Math.max(0, Math.min(1, deploy + (down ? dt / 2 : -1)))
      const ease = deploy * deploy * (3 - 2 * deploy)
      landedFor = landed ? landedFor + dt : 0
      stand?.(ease, landedFor)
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
