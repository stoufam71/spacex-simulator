// An astronaut in SpaceX's launch suit, strapped into a Dragon seat. The suit's cut follows a front and back picture of it, the seat follows NASA's photos.
// Origin between the hips, +y toward the head, +z the way they face.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { deg } from './vehicles.ts'

export const paint = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
export const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
/** A rounded bar between two points. */
export function limb(a: THREE.Vector3, b: THREE.Vector3, r: number, round = 16) {
  const way = b.clone().sub(a)
  return new THREE.CapsuleGeometry(r, way.length(), round / 4, round)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), way.clone().normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
}
export const slab = (w: number, h: number, d: number, r = 0.03) => new RoundedBoxGeometry(w, h, d, r < 0.01 ? 1 : 2, r)
export const both = (part: (side: number) => THREE.BufferGeometry[]) => [-1, 1].flatMap(part)
export function put(parent: THREE.Object3D, parts: THREE.BufferGeometry[], material: THREE.Material) {
  const mesh = new THREE.Mesh(mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p)), material) // rounded boxes have no index
  parent.add(mesh)
  return mesh
}

type Draw = (c: CanvasRenderingContext2D) => void
const WHITE = '#e7e5e0', BLACK = '#26272a', SEAM = '#33353a'

/** Cloth, painted on a square of 1000 by 1000: 0 is the back, 250 the inside, 500 the front, 750 the outside. The top is where the sleeve or leg starts. */
function cloth(draw: Draw, roughness = 0.78) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const c = canvas.getContext('2d')!
  c.scale(1.024, 1.024)
  c.fillStyle = WHITE
  c.fillRect(0, 0, 1000, 1000)
  c.lineJoin = c.lineCap = 'round'
  draw(c)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return new THREE.MeshStandardMaterial({ map, roughness })
}
const trace = (c: CanvasRenderingContext2D, points: number[]) => { c.beginPath(); for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]) }
const patch = (c: CanvasRenderingContext2D, color: string, ...points: number[]) => { trace(c, points); c.closePath(); c.fillStyle = color; c.fill() }
const seam = (c: CanvasRenderingContext2D, wide: number, ...points: number[]) => { trace(c, points); c.strokeStyle = SEAM; c.lineWidth = wide; c.stroke() }

const torso: Draw = (c) => {
  for (const x of [250, 750]) patch(c, BLACK, x - 45, 430, x + 45, 430, x + 72, 560, x + 62, 700, x + 78, 1000, x - 78, 1000, x - 62, 700, x - 72, 560)
  for (const k of [-1, 1]) {
    seam(c, 3, 500 + k * 175, 235, 500 + k * 128, 330, 500 + k * 105, 480, 500 + k * 100, 1000) // long seams down the front and the back
    seam(c, 3, 500 + k * 500 - k * 150, 235, 500 + k * 500 - k * 115, 330, 500 + k * 500 - k * 95, 480, 500 + k * 500 - k * 100, 1000)
    seam(c, 5, 500 + k * 215, 120, 500 + k * 175, 175, 500 + k * 175, 290, 500 + k * 215, 335) // the yoke on the shoulder
    seam(c, 5, 500 + k * 285, 120, 500 + k * 325, 175, 500 + k * 325, 290, 500 + k * 285, 335)
    seam(c, 8, 500 + k * 92, 190, 500 + k * 66, 290, 500 + k * 54, 345)
  }
  seam(c, 15, 446, 345, 554, 345) // the notch under the collar
}
const leg: Draw = (c) => {
  patch(c, BLACK, 660, 0, 890, 0, 890, 400, 660, 340)
  seam(c, 4, 600, 0, 600, 365)
  c.fillStyle = 'rgba(0, 0, 0, .05)' // the quilted knee
  for (let y = 400; y < 720; y += 104) c.fillRect(395, y, 235, 52)
  for (let y = 415; y < 720; y += 52) seam(c, 2.5, 390, y, 630, y)
  seam(c, 5, 395, 365, 600, 365, 632, 410, 632, 725, 390, 725, 395, 365)
}
const sleeve = (badge: Draw): Draw => (c) => {
  patch(c, BLACK, 600, 130, 900, 130, 915, 350, 870, 410, 630, 410, 585, 350)
  c.save(); c.translate(745, 285); badge(c); c.restore()
  patch(c, BLACK, 180, 330, 300, 330, 290, 600, 215, 600) // inside the upper arm
  for (const x of [0, 1000]) { // ribbed elbow, on the seam at the back
    seam(c, 5, x - 135, 500, x - 100, 460, x + 100, 460, x + 135, 500, x + 135, 690, x + 100, 730, x - 100, 730, x - 135, 690, x - 135, 500)
    patch(c, '#1b1c1e', x - 112, 515, x - 82, 480, x + 82, 480, x + 112, 515, x + 112, 675, x + 82, 710, x - 82, 710, x - 112, 675)
    c.fillStyle = '#34363a'
    for (let y = 492; y < 705; y += 17) c.fillRect(x - 100, y, 200, 5)
  }
  patch(c, BLACK, 715, 765, 790, 765, 790, 930, 900, 945, 900, 1000, 610, 1000, 610, 945, 715, 930) // forearm and cuff
}
const flag: Draw = (c) => { // stars to the front
  c.fillStyle = '#b3273a'; c.fillRect(-82, -47, 164, 94)
  c.fillStyle = '#f4f4f2'
  for (let i = 1; i < 13; i += 2) c.fillRect(-78, -43 + (i * 86) / 13, 156, 6.6)
  c.fillStyle = '#2b3566'; c.fillRect(-78, -43, 66, 46)
  c.fillStyle = '#fff'
  for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) c.fillRect(-73 + x * 10, -39 + y * 8.5, 3, 3)
}
const swoosh: Draw = (c) => { // drawn the other way round, because the right sleeve shows it mirrored
  c.scale(-1, 1)
  patch(c, '#2f62b5', -70, 45, -20, -8, 25, 45)
  c.strokeStyle = '#f2f2f0'
  c.lineWidth = 9
  c.beginPath(); c.moveTo(-62, 40); c.quadraticCurveTo(-5, -18, 78, -52); c.stroke()
}

/** A smooth sleeve along a path. Every stop is x, y, z, then half its width and half its depth. `front` and `out` say which way the cloth faces, `last` where its front has turned to at the end. */
function sew(stops: number[][], front: THREE.Vector3, out: THREE.Vector3, along = 32, round = 28, last = front) {
  const path = new THREE.CatmullRomCurve3(stops.map(([x, y, z]) => v(x, y, z)))
  const size = new THREE.CatmullRomCurve3(stops.map((s) => v(s[3], s[4], 0)), false, 'catmullrom', 0.5)
  const at: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = []
  for (let i = 0; i <= along; i++) {
    const t = i / along, p = path.getPoint(t), way = path.getTangent(t), r = size.getPoint(t)
    const f = front.clone().lerp(last, t)
    f.addScaledVector(way, -f.dot(way)).normalize()
    const side = way.clone().cross(f)
    if (side.dot(out) < 0) side.negate()
    for (let j = 0; j <= round; j++) {
      const a = (j / round - 0.5) * 2 * Math.PI
      const q = p.clone().addScaledVector(side, Math.sin(a) * r.x).addScaledVector(f, Math.cos(a) * r.y)
      const n = side.clone().multiplyScalar(Math.sin(a) / r.x).addScaledVector(f, Math.cos(a) / r.y).normalize()
      at.push(q.x, q.y, q.z); normal.push(n.x, n.y, n.z); uv.push(j / round, 1 - t)
      if (i === along || j === round) continue
      const k = i * (round + 1) + j, turned = side.clone().cross(f).dot(way) < 0
      index.push(...(turned ? [k, k + 1, k + round + 1, k + 1, k + round + 2, k + round + 1] : [k, k + round + 1, k + 1, k + 1, k + round + 1, k + round + 2]))
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return g
}

const step = THREE.MathUtils.smoothstep
/** Where the band over the crown runs: how far forward, at an angle from straight up. */
const bandAt = (a: number) => -0.3 + 0.65 * Math.sin(a) ** 2
const LEDGE = 0.12 // height of the ledge around the back, as a slope from the middle
/** The helmet's outside in a direction: an egg leaning back, with the chin pushed forward. In front of the band and under the ledge it stands a little higher. */
function shellAt(way: THREE.Vector3, lift = 0) {
  const d = way.clone().normalize(), t = d.clone().applyAxisAngle(v(1, 0, 0), 0.24)
  const raised = Math.max(step(d.z / Math.hypot(d.x, d.y, 0.01) - bandAt(Math.atan2(d.x, d.y)), 0, 0.05), 1 - step(d.y / Math.hypot(d.x, d.z, 0.01), LEDGE - 0.08, LEDGE))
  d.multiplyScalar((0.147 + lift + 0.006 * raised) / Math.hypot(t.x / 0.87, t.y / 1.1, t.z / 1.07))
  const low = THREE.MathUtils.clamp(-d.y / 0.15, 0, 1), ahead = step(d.z, -0.05, 0.1)
  d.x *= 1 - 0.1 * low
  d.z += 0.024 * low * ahead
  return d
}
/** The opening for the neck: low at the chin, high at the nape. Angles from straight up. */
const hem = (a: number) => (130 + 23 * Math.cos(a) + 4 * Math.cos(2 * a)) * deg
const around = (a: number, w: number) => v(Math.sin(w) * Math.sin(a), Math.cos(w), Math.sin(w) * Math.cos(a))
/** The visor's outline seen from the front, in degrees from its middle: wide above, straight sides, and a broad chin. */
const right: [number, number][] = [[24, 46], [40, 32], [46, 11], [42, -10], [35, -26], [27, -37], [14, -41]]
const OUTLINE = new THREE.CatmullRomCurve3([[0, 50], ...right, [0, -42], ...right.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => v(x, y, 0)), true).getSpacedPoints(72).slice(0, 72)
const visorAt = (p: THREE.Vector3, share: number, lift: number) => { // seen a little from below
  const w = p.length() * share * deg, a = Math.atan2(p.x, p.y)
  return shellAt(v(Math.sin(w) * Math.sin(a), Math.sin(w) * Math.cos(a), Math.cos(w)).applyAxisAngle(v(1, 0, 0), 0.05), lift)
}
/** A closed surface of rings, from a point out to the last ring. */
function dome(rings: number, n: number, point: (ring: number, i: number) => THREE.Vector3) {
  const at: THREE.Vector3[] = [], index: number[] = []
  for (let r = 0; r <= rings; r++) for (let i = 0; i < n; i++) at.push(point(r / rings, i))
  for (let r = 0; r < rings; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b = r * n + ((i + 1) % n)
    index.push(a, a + n, b, b, a + n, b + n)
  }
  const g = new THREE.BufferGeometry().setFromPoints(at)
  g.setAttribute('uv', new THREE.Float32BufferAttribute(at.flatMap(() => [0, 0]), 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}
/** Its reflection of the cabin is added once the cabin is there. */
export const visor = new THREE.MeshStandardMaterial({ color: 0x020203, roughness: 0.06, metalness: 0.2 })
const rope = (points: THREE.Vector3[], r: number, closed = false) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), closed ? 64 : 16, r, 6, closed)

let one: THREE.Group | undefined
/** Adds an astronaut in a seat. Returns the parts that move: the head, and the arms from the shoulders. */
export function buildAstronaut(parent: THREE.Object3D) {
  const who = (one ??= makeAstronaut()).clone() // they share their shapes and cloth
  parent.add(who)
  return { head: who.getObjectByName('head')!, arms: who.getObjectByName('arms')! }
}

function makeAstronaut() {
  const parent = new THREE.Group()
  const m = {
    hard: paint(0xf1f1ef, 0.2), neck: paint(0x2b2c2f, 0.88), white: paint(0xe7e5e0, 0.78), glove: paint(0x2a2b2e, 0.7), boot: paint(0x4b4946, 0.48), sole: paint(0x34332f, 0.7), dark: paint(0x1d1e21, 0.5),
    black: paint(0x121316, 0.85), shell: paint(0xdfe1e3, 0.35), carbon: paint(0x15171a, 0.4, 0.2), steel: paint(0xa4a9af, 0.35, 0.8),
  }

  // Seat: a white shell with black cushions, wings beside the helmet, and a frame under the legs
  const back = new THREE.Shape([[-0.15, -0.14], [0.15, -0.14], [0.27, 0.12], [0.285, 0.52], [0.2, 0.7], [0.18, 0.93], [0.1, 1], [-0.1, 1], [-0.18, 0.93], [-0.2, 0.7], [-0.285, 0.52], [-0.27, 0.12]].map(([x, y]) => new THREE.Vector2(x, y)))
  const bevel = { bevelSize: 0.02, bevelThickness: 0.025, bevelSegments: 4 }
  put(parent, [new THREE.ExtrudeGeometry(back, { depth: 0.04, ...bevel }).translate(0, 0, -0.27),
    ...both((k) => [slab(0.035, 0.42, 0.2, 0.016).rotateX(-0.12).translate(k * 0.285, 0.2, -0.13), slab(0.045, 0.1, 0.46, 0.02).rotateX(-0.2).translate(k * 0.285, 0.03, 0.1)])], m.shell)
  put(parent, [new THREE.ExtrudeGeometry(back, { depth: 0.03, ...bevel }).scale(0.9, 0.95, 1).translate(0, 0.02, -0.2), slab(0.46, 0.09, 0.46).rotateX(-0.36).translate(0, -0.07, 0.12), slab(0.26, 0.24, 0.06).translate(0, 0.78, -0.16),
    ...both((k) => [slab(0.05, 0.27, 0.17, 0.022).rotateY(-k * 0.3).translate(k * 0.185, 0.77, -0.09), slab(0.05, 0.02, 0.36, 0.008).rotateX(-0.2).translate(k * 0.285, 0.09, 0.1)])], m.black)
  put(parent, [...both((k) => [limb(v(k * 0.2, 0.06, 0.36), v(k * 0.2, -0.3, 0.7), 0.014)]), slab(0.42, 0.03, 0.17, 0.012).rotateX(0.75).translate(0, -0.3, 0.74), limb(v(-0.2, -0.1, 0.51), v(0.2, -0.1, 0.51), 0.012)], m.carbon)

  // Suit
  put(parent, [sew([[0, 0.535, -0.005, 0.088, 0.078], [0, 0.51, -0.005, 0.15, 0.088], [0, 0.465, -0.005, 0.192, 0.104], [0, 0.4, 0, 0.196, 0.124], [0, 0.28, 0, 0.18, 0.128], [0, 0.12, 0, 0.17, 0.124], [0, 0.02, 0, 0.186, 0.13], [0, -0.04, 0, 0.17, 0.12]], v(0, 0, 1), v(1, 0, 0), 40, 40)], cloth(torso))
  put(parent, both((k) => [sew([[k * 0.09, 0.03, -0.02, 0.092, 0.092], [k * 0.105, 0.09, 0.13, 0.09, 0.09], [k * 0.115, 0.165, 0.3, 0.082, 0.082], [k * 0.12, 0.195, 0.435, 0.078, 0.08], [k * 0.122, 0.12, 0.52, 0.074, 0.074], [k * 0.123, 0.04, 0.575, 0.066, 0.066]], v(0, 1, 0.6), v(k, 0, 0))]), cloth(leg))
  put(parent, both((k) => [ // tall boots
    sew([[k * 0.123, 0.082, 0.548, 0.077, 0.077], [k * 0.123, 0.03, 0.583, 0.074, 0.074], [k * 0.125, -0.07, 0.65, 0.064, 0.066], [k * 0.126, -0.15, 0.705, 0.052, 0.056], [k * 0.126, -0.2, 0.74, 0.048, 0.054]], v(0, 0.6, 0.8), v(k, 0, 0), 24, 28),
    limb(v(k * 0.126, -0.185, 0.725), v(k * 0.132, -0.105, 0.83), 0.047)]), m.boot)
  const cuff = (k: number, y: number, z: number, r: number, tube: number) => new THREE.TorusGeometry(r, tube, 8, 40).rotateX(0.98).translate(k * 0.123, y, z)
  put(parent, both((k) => [cuff(k, 0.082, 0.548, 0.0745, 0.0035), cuff(k, 0.045, 0.573, 0.0755, 0.0018), rope([v(k * 0.123, 0.09, 0.64), v(k * 0.124, 0.02, 0.678), v(k * 0.126, -0.06, 0.717), v(k * 0.128, -0.11, 0.752)], 0.0018),
    slab(0.088, 0.21, 0.02, 0.009).rotateX(0.92).translate(k * 0.129, -0.175, 0.806)]), m.sole)
  put(parent, both((k) => [sew([[0.025, 0.155, 0.13], [0.05, 0.28, 0.129], [0.08, 0.4, 0.118], [0.098, 0.465, 0.093], [0.107, 0.508, 0.062], [0.112, 0.531, 0], [0.112, 0.522, -0.075], [0.112, 0.44, -0.135]].map(([x, y, z]) => [k * x, y, z, 0.022, 0.0045]), v(0, 0, 1), v(k, 0, 0), 40, 12, v(0, 1, -0.6)), limb(v(0, 0.15, 0.137), v(k * 0.2, 0.05, -0.02), 0.013, 8)]), m.black) // harness
  put(parent, [rope([v(-0.12, 0.2, 0.24), v(-0.2, 0.22, 0.24), v(-0.25, 0.1, 0.14), v(-0.24, -0.08, 0.05)], 0.014)], m.carbon) // air and power, from the seat to the right thigh
  put(parent, [slab(0.06, 0.06, 0.02, 0.006).translate(0, 0.16, 0.142), slab(0.05, 0.03, 0.05, 0.008).translate(-0.125, 0.222, 0.24)], m.steel)

  // Helmet: a glossy black visor, flush in a white shell that is open under the chin
  const head = new THREE.Group()
  head.name = 'head'
  head.position.set(0, 0.715, 0.01)
  const n = 72, shell = (lift: number) => dome(44, n, (r, i) => shellAt(around((i / n) * 2 * Math.PI, r * hem((i / n) * 2 * Math.PI)), lift))
  const edge = Array.from({ length: n }, (_, i) => shellAt(around((i / n) * 2 * Math.PI, hem((i / n) * 2 * Math.PI)), -0.008))
  const line = (points: number, at: (t: number) => THREE.Vector3) => Array.from({ length: points }, (_, i) => at(i / (points - 1)))
  const band = line(40, (t) => { const a = (t - 0.5) * 2 * 83 * deg; return shellAt(v(Math.sin(a), Math.cos(a), bandAt(a) + 0.006), 0.0022) })
  const ledge = line(40, (t) => shellAt(v(Math.cos(t * Math.PI), LEDGE + 0.004, 0.35 - 1.35 * Math.sin(t * Math.PI)), 0.0015))
  const trim = (share: number, lift: number, r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(OUTLINE.map((p) => visorAt(p, share, lift)), true), 108, r, 6, true)
  put(head, [shell(0), new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true), 72, 0.0088, 8, true), trim(1.075, -0.001, 0.0042)], m.hard)
  put(head, [shell(-0.014)], new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9, side: THREE.BackSide })) // the padding, seen from below
  put(head, [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(band), 48, 0.0014, 5), new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ledge), 48, 0.0014, 5), trim(1.005, 0, 0.0034)], m.dark)
  put(head, [trim(1.035, 0.0005, 0.0022)], m.steel)
  put(head, [dome(12, OUTLINE.length, (r, i) => visorAt(OUTLINE[OUTLINE.length - 1 - i], r, 0.0005 + 0.003 * (1 - r ** 4)))], visor)
  parent.add(head)
  put(parent, [sew([[0, 0.75, -0.012, 0.064, 0.068], [0, 0.65, -0.012, 0.062, 0.067], [0, 0.59, -0.01, 0.066, 0.069], [0, 0.545, -0.006, 0.08, 0.074], [0, 0.5, -0.005, 0.082, 0.072]], v(0, 0, 1), v(1, 0, 0), 20, 32)], m.neck)

  // Arms, from the shoulders
  const arms = new THREE.Group()
  arms.name = 'arms'
  arms.position.set(0, 0.455, 0)
  const arm = (k: number) => sew([[k * 0.13, 0.005, -0.005, 0.05, 0.066], [k * 0.195, -0.015, 0, 0.072, 0.076], [k * 0.228, -0.11, 0.025, 0.066, 0.07], [k * 0.248, -0.205, 0.085, 0.056, 0.056], [k * 0.224, -0.218, 0.2, 0.054, 0.054], [k * 0.178, -0.168, 0.315, 0.043, 0.043]], v(0, 0.1, 1), v(k, 0.2, 0), 32, 28, v(0, 1, 0.1))
  put(arms, [arm(1)], cloth(sleeve(flag)))
  put(arms, [arm(-1)], cloth(sleeve(swoosh)))
  // Gloves: white over the back of the hand, dark palm and fingers
  const hand = (k: number) => { const wrist = v(k * 0.178, -0.168, 0.315), aim = v(-k * 0.3, 0.14, 0.95).normalize(); return { aim, wrist, palm: wrist.clone().addScaledVector(aim, 0.08) } }
  put(arms, both((k) => { const { aim, wrist, palm } = hand(k); return [limb(wrist.clone().addScaledVector(aim, 0.02).add(v(0, 0.004, 0)), palm.clone().addScaledVector(aim, -0.022).add(v(0, 0.004, 0)), 0.038)] }), m.white)
  put(arms, both((k) => {
    const { aim, wrist, palm } = hand(k)
    return [limb(wrist.clone().add(v(0, -0.012, 0)), palm.clone().add(v(0, -0.011, 0)), 0.035), limb(palm.clone().add(v(-k * 0.026, 0.004, -0.03)), palm.clone().add(v(-k * 0.055, 0.004, 0.028)), 0.0125, 10),
      ...[-1.5, -0.5, 0.5, 1.5].flatMap((f) => { // each finger bends over the knee
        const root = palm.clone().add(v(f * 0.0195, 0.004, 0.018)), joint = root.clone().addScaledVector(aim, 0.045).add(v(0, -0.004, 0))
        return [limb(root, joint, 0.0116, 8), limb(joint, joint.clone().addScaledVector(aim, 0.022).add(v(0, -0.026, 0)), 0.0108, 8)]
      })]
  }), m.glove)
  parent.add(arms)
  return parent
}
