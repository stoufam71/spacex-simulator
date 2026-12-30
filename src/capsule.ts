// Dragon, its trunk and parachutes, Falcon's upper stage under it, and the space station. Shapes and markings follow NASA's photos.
// The capsule's origin is the middle of its heat shield, +y points to the nose. Angles go around the hull from +x toward +z.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { ON_TOP } from './dragon.ts'
import { add, addNozzles, addSwivelling, box, dark, engineLayout, lathe, letters, metal, MOUTH, swing, SWIVEL, tube, turners, WIND_DOWN, type Rocket } from './rockets.ts'
import type { State } from './sim.ts'
import { deg, VEHICLES } from './vehicles.ts'

const clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep
const BOTTOM = 0.1, TIP = 4.45
const SEAM = 3.35, SLOPE = 0.23 // where the nose cap opens. The cut is tilted: higher on the hatch side, lower at the hinge.
const TRUNK = 3.45
const HATCH = 90 // degrees: the side with the hatch, windows and white half of the trunk. The cap's hinge and the solar cells are opposite.
const PODS = [30, 150, 210, 330] // the escape engines, a pair on each flank
// Windows, hatch and thruster openings: measured on the drawing at spacex.com/vehicles/dragon
interface Opening { x: number; y: number; long: number; short: number; turn: number } // centimetres, x to the right and y down as seen from outside, degrees clockwise
const CLUSTERS = [57.7, 122.3, 237.7, 302.3], CLUSTER_UP = 1.34 // three small thrusters in each
const PORTS: Record<'pod' | 'hatch' | 'aft', Opening> = { // named after where the gas goes, along `turn`. x is toward the pod.
  pod: { x: -4.3, y: -20.8, long: 15.2, short: 6.3, turn: 38 },
  hatch: { x: 0.6, y: 0, long: 12.8, short: 7.2, turn: 148 },
  aft: { x: 15.9, y: 29.4, long: 12.5, short: 5.5, turn: 84 },
}
const WINDOWS = [HATCH - 37, HATCH + 37], WINDOW_UP = 2.2
const WINDOW: Opening = { x: 0, y: 0, long: 25, short: 16.8, turn: 90 }
const podSide = (cluster: number) => (cluster % 180 < 90 ? 1 : -1) // the pod is to the right of these clusters, and to the left of the others
// Radius, height: traced from NASA's long-lens photos of Crew-3 (the wall) and CRS-28 (the pods)
const WALL: [number, number][] = [[1.86, BOTTOM], [1.955, 0.13], [1.97, 0.17], [1.945, 0.27], [1.905, 0.39], [1.87, 0.5], [1.79, 0.77], [1.73, 1.02], [1.605, 1.53], [1.464, 2.04], [1.323, 2.56], [1.167, 3.07], [1.07, 3.32], [0.948, 3.58], [0.8, 3.83], [0.61, 4.09], [0.36, 4.32], [0.17, 4.42], [0.001, TIP]]
const POD: [number, number][] = [[1.955, 0.42], [1.98, 0.81], [1.952, 1.2], [1.893, 1.59], [1.727, 2.06], [1.542, 2.53], [1.424, 2.805], [1.27, 3.14], [1.15, 3.4]]
const seamAt = (angle: number) => SEAM + SLOPE * Math.sin(angle * deg)

/** Height of the cut at `z`: the same slope as `seamAt`, for the wall under the cap. */
const cutAt = (z: number) => SEAM + (z + 0.1) * (SLOPE / 1.07)

/** Radius of an outline at a height. */
function outline(points: [number, number][]) {
  const p = new THREE.CatmullRomCurve3(points.map(([r, y]) => new THREE.Vector3(r, y, 0))).getSpacedPoints(120)
  return (y: number) => {
    const i = p.findIndex((q) => q.y >= y)
    if (i < 1) return p[i < 0 ? 120 : 0].x
    const a = p[i - 1], b = p[i]
    return a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)
  }
}
const radiusAt = outline(WALL), podAt = outline(POD)
/** The wall's radius at an angle: it is a little wider across the flanks, under the nose and just above the rim. */
const wallAt = (y: number, angle: number) => radiusAt(y) * (1 + Math.cos(angle * deg) ** 2 * (0.05 * smooth(y, 1.9, 3.3) + 0.032 * smooth(y, 0.15, 0.4) * (1 - smooth(y, 0.5, 1.7))))

const ARCH = 1.64, BEND = 0.13 // the escape engines' hollows: height of the top, and radius of its corners
/** Metres straight across from the middle of a pod to either side of its hollow. Seen face on, both sides are equal, straight lines down to the rim. */
const spread = (y: number) => 0.26 + 0.4 * (ARCH - y)

function picture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.anisotropy = 8
  return map
}

/** NASA's red worm, 100 wide and 27 high around the middle. */
export function worm(c: CanvasRenderingContext2D) {
  c.save()
  c.scale(100 / 246, 100 / 246)
  c.translate(-123, -34)
  c.strokeStyle = '#c8372d'
  c.lineWidth = 15
  c.lineCap = c.lineJoin = 'round'
  for (const path of ['M0 68V12Q0 0 10 0Q18 0 22 10L36 58Q40 68 48 68Q58 68 58 56V0', 'M78 68L96 8Q100 0 104 8L122 68', 'M186 0H156Q140 0 140 17T156 34H170Q186 34 186 51T170 68H140', 'M202 68L220 8Q224 0 228 8L246 68']) c.stroke(new Path2D(path))
  c.restore()
}

/** NASA's round blue badge, 100 wide. */
function badge(c: CanvasRenderingContext2D) {
  c.fillStyle = '#1d4f9e'
  c.beginPath(); c.arc(0, 0, 50, 0, 7); c.fill()
  c.strokeStyle = '#fff'
  c.lineWidth = 2
  c.beginPath(); c.ellipse(0, 0, 44, 15, -0.5, 0, 7); c.stroke()
  c.fillStyle = '#fff'
  c.font = '700 30px Georgia, serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText('NASA', 0, 1)
  c.strokeStyle = '#d8352a'
  c.lineWidth = 5
  c.stroke(new Path2D('M-54 14C-20 2 20-8 52-34M-46 20C-10 14 20 18 40 34'))
}

/** The capsule's skin, unrolled: windows, hatch, thruster openings and markings. */
const skin = (cargo: boolean) => picture(4096, 2048, (c) => {
  const top = SEAM + SLOPE, tall = 2048 / (top - BOTTOM)
  c.fillStyle = '#eceeef'
  c.fillRect(0, 0, 4096, 2048)
  /** Draws in centimetres around a point on the hull, x to the right as seen from outside. */
  const on = (angle: number, up: number, draw: () => void) => {
    for (const x of angle < 10 ? [0, 4096] : [(1 - angle / 360) * 4096]) { // twice across the join
      c.save()
      c.translate(x, (top - up) * tall)
      c.scale(4096 / (2 * Math.PI * radiusAt(up)) / 100, tall / 100)
      draw()
      c.restore()
    }
  }
  const line = (color: string, width: number, draw: () => void) => { c.strokeStyle = color; c.lineWidth = width; c.beginPath(); draw(); c.stroke() }
  const oval = (x: number, y: number, w: number, h: number, turn = 0) => { c.beginPath(); c.ellipse(x, y, w, h, turn, 0, 7) }

  // The dark coating: around the base, and in the hollows with a lip around each
  if (!cargo) {
    c.fillStyle = '#3b3e43'
    c.fillRect(0, (top - 0.42) * tall, 4096, 2048)
    for (const pod of PODS) {
      const arch = (lip: number) => {
        const high = ARCH + lip, bend = BEND + lip
        const at = (side: number, y: number, more = 0): [number, number] => [(1 - (pod + side * Math.asin((spread(y) + lip + more) / podAt(y)) / deg) / 360) * 4096, (top - y) * tall]
        c.beginPath()
        c.moveTo(...at(-1, 0.42, 0.1))
        c.quadraticCurveTo(...at(-1, 0.42), ...at(-1, 0.58))
        for (let y = 0.65; y < high - bend; y += 0.05) c.lineTo(...at(-1, y))
        c.quadraticCurveTo(...at(-1, high), ...at(-1, high, -bend))
        c.lineTo(...at(1, high, -bend))
        c.quadraticCurveTo(...at(1, high), ...at(1, high - bend))
        for (let y = high - bend; y > 0.6; y -= 0.05) c.lineTo(...at(1, y))
        c.quadraticCurveTo(...at(1, 0.42), ...at(1, 0.42, 0.1))
        c.fill()
      }
      c.fillStyle = '#3b3e43'
      arch(0.08)
      const shade = c.createLinearGradient(0, (top - ARCH) * tall, 0, (top - 0.7) * tall)
      shade.addColorStop(0, '#17181b')
      shade.addColorStop(1, '#3b3e43')
      c.fillStyle = shade
      arch(0)
    }
  }

  // Joints of the panels
  c.fillStyle = 'rgba(90,96,104,.3)'
  c.fillRect(0, (top - 0.42) * tall, 4096, 3)
  for (const a of [0, 180]) for (const side of [-6, 6]) for (let up = 0.55; up < 2.9; up += 0.07) on(a + side, up, () => { c.fillStyle = 'rgba(90,96,104,.4)'; oval(0, 0, 0.7, 0.7); c.fill() }) // rivets between the pods

  /** Cuts a hole. The recess behind it is a separate part. */
  const hole = ({ x, y, long, short, turn }: Opening) => {
    c.fillStyle = '#a9aeb2'
    oval(x, y, long + 0.7, short + 0.7, turn * deg); c.fill()
    c.globalCompositeOperation = 'destination-out'
    oval(x, y, long - 0.3, short - 0.3, turn * deg); c.fill()
    c.globalCompositeOperation = 'source-over'
  }
  for (const a of CLUSTERS) on(a, CLUSTER_UP, () => {
    c.scale(podSide(a), 1)
    line('rgba(70,74,80,.75)', 0.6, () => { // the panel around all three
      const p = [[-8.5, -31.9], [7.8, -26.6], [19, -14.8], [21, -5.6], [22.4, 36.3], [20.5, 42.5], [13.6, 47.9], [3.9, 43.6], [0.1, 32.5], [-0.4, 23.6], [-7.1, 17.7], [-16.9, 16.7], [-22.8, 11.7], [-22.6, 3.8], [-13.4, -7.7], [-14.2, -14.7], [-19, -21.8], [-16.4, -29.6]]
      p.forEach(([x, y], i) => { const [u, v] = p[(i + 1) % p.length]; c.quadraticCurveTo(x, y, (x + u) / 2, (y + v) / 2) })
      c.closePath()
    })
    Object.values(PORTS).forEach(hole)
  })
  for (const a of [0, 180]) for (const side of [-10, 10]) on((a + side + 360) % 360, 3.1, () => { c.fillStyle = '#0d0f12'; oval(0, 0, 6, 9); c.fill() })

  // Hatch, with a window on either side and a service panel below
  on(HATCH, 2.22, () => {
    line('rgba(80,86,94,.5)', 0.7, () => c.roundRect(-52, -53, 104, 106, 17))
    line('rgba(90,96,104,.45)', 0.6, () => c.roundRect(21, -10, 24, 19, 6))
  })
  on(HATCH, 1.04, () => line('rgba(80,86,94,.45)', 0.7, () => c.roundRect(-62, -58, 124, 116, 14)))
  if (!cargo) for (const a of WINDOWS) on(a, WINDOW_UP, () => {
    line('rgba(90,96,104,.4)', 0.5, () => c.ellipse(0, 0, 25, 31.5, 0, 0, 7))
    hole(WINDOW)
  })
  on(HATCH - 26, 0.61, () => { // the plate the trunk's arm plugs into, bare once the trunk has left
    c.fillStyle = '#b4b8bc'
    c.fillRect(-13, -20, 26, 42)
    line('rgba(40,44,50,.9)', 0.7, () => { c.rect(-13, -20, 26, 42); c.moveTo(-13, 15); c.lineTo(13, 15) })
    c.fillStyle = '#14161a'
    for (const y of [-12, -7, 3, 8]) { oval(-7, y, 1.7, 1.9); c.fill() }
    c.fillStyle = '#8d9297'
    for (const [x, y] of [[2, -13], [8, -9], [3, -4], [8, 1], [2, 5], [7, 10]]) { oval(x, y, 2.1, 2.1); c.fill() }
    for (const x of [-11, 0, 11]) for (const y of [-18, 13, 19]) { oval(x, y, 0.8, 0.8); c.fill() }
  })

  // The covers of the escape engines
  if (!cargo) for (const a of PODS) on(a, 1.3, () => line('rgba(120,126,134,.6)', 0.9, () => { for (const x of [-10, 10]) { c.moveTo(x + 9, 0); c.ellipse(x, 0, 9, 9, 0, 0, 7) } }))

  on(HATCH, 0.65, () => {
    c.save()
    c.scale(0.164, 0.164)
    c.translate(-745, -395)
    c.fillStyle = '#15171a'
    c.fill(new Path2D('M645 310L705 334Q760 345 785 362L845 388L856 416L838 417L812 404Q770 402 741 418Q735 400 715 396Q685 388 662 394Q682 380 679 362Q672 340 625 314L712 350Z'))
    c.strokeStyle = '#eceeef'
    c.lineWidth = 3.5
    c.stroke(new Path2D('M684 345L738 379L792 384L846 396'))
    c.restore()
    c.scale(1.35, 1)
    c.font = '600 6.4px Arial, sans-serif'
    c.letterSpacing = '2.6px'
    c.textAlign = 'center'
    c.fillStyle = '#15171a'
    c.fillText('DRAGON', 1.3, 10.5)
  })
  const X = new Path2D('M-19-9H-9L13 11H3ZM-23 11H-14C0-3 18-12 46-15C16-14-8-5-23 11Z') // with its long tail
  on(270, 0.86, () => {
    c.scale(0.8, 0.8)
    c.translate(-5, 0)
    c.fillStyle = '#23272c'
    c.fill(X)
  })
  if (!cargo) on(HATCH, 3.08, () => {
    c.fillStyle = '#1b2c55'
    c.scale(0.34, 0.34)
    c.translate(-165, -34)
    for (const [, shape] of letters) c.fill(new Path2D(shape))
  })
  for (const a of [249, 291]) on(a, 0.92, () => {
    line('rgba(60,66,74,.8)', 1, () => c.roundRect(-15, -23, 30, 46, [3, 12, 12, 3]))
    c.fillStyle = '#6d747c'
    for (const x of [-10, 0, 10]) for (const y of [-17, 17]) { oval(x, y, 1.5, 1.5); c.fill() }
    for (const x of [-10, 10]) for (const y of [-6, 6]) { oval(x, y, 1.5, 1.5); c.fill() }
  })
  for (const a of PODS.filter((_, i) => i % 2 === 0)) on(a, 2.28, () => { c.scale(0.42, 0.42); worm(c) })
  for (const a of PODS.filter((_, i) => i % 2)) on(a, 2.28, () => {
    c.scale(0.88, 0.88)
    for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#f3f3f3' : '#b22234'; c.fillRect(-23, -12 + i * 1.85, 46, 1.9) }
    c.fillStyle = '#3c3b6e'
    c.fillRect(-23, -12, 19, 13)
  })
})

/** Makes the shading the same on both sides of the join of a surface that goes all the way round. */
function joinSeam(geometry: THREE.BufferGeometry, around: number, up: number) {
  const n = geometry.getAttribute('normal')
  for (let k = 0; k <= up; k++) {
    const a = k * (around + 1), b = a + around
    const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize()
    n.setXYZ(a, v.x, v.y, v.z)
    n.setXYZ(b, v.x, v.y, v.z)
  }
}

/** A smooth surface that goes all the way round. `at` gives its radius and height for an angle and 0 to 1 from bottom to top. */
function shell(up: number, at: (angle: number, k: number) => [number, number]) {
  const around = 96
  const geometry = new THREE.CylinderGeometry(1, 1, 1, around, up, true)
  const p = geometry.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const angle = (1 - (i % (around + 1)) / around) * 360
    const [r, y] = at(angle, p.getY(i) + 0.5)
    p.setXYZ(i, Math.cos(angle * deg) * r, y, Math.sin(angle * deg) * r)
  }
  geometry.computeVertexNormals()
  joinSeam(geometry, around, up)
  return geometry
}

/** The nose above the tilted cut. */
const nose = (shrink = 1) => shell(32, (angle, k) => {
  const low = seamAt(angle), y = low + (TIP - low) * Math.sin(k * Math.PI / 2)
  return [wallAt(y, angle) * shrink, y - (1 - shrink)]
})

/** The wall with its four raised pods. On Crew Dragon each has an arched hollow that the escape engines fire out of. */
function hullAt(y: number, angle: number, cargo: boolean) {
  const skin = wallAt(y, angle)
  const flank = Math.abs(Math.sin(angle * deg)) < 0.5 // the side of a pod that faces the other pod. On its other side it stops short of the windows and thrusters.
  const off = podAt(y) * Math.sin(Math.min(...PODS.map((pod) => Math.abs(((angle - pod + 540) % 360) - 180))) * deg) // straight across from the middle of the nearest pod
  const high = y > 0.42 ? Math.max(0, podAt(y) - skin) * smooth(seamAt(angle) - y, 0, 0.5) : 0 // ends at the seam
  const brow = 0.32 + 0.25 * (ARCH - y) + 0.15 * Math.hypot(ARCH - y, 0.15) // the pod is level to just past its hollow, then drops: gently between two pods, quickly before the thrusters
  let r = skin + high * (cargo ? 0.85 : 1) * (1 - smooth(off, brow, brow + (flank ? 0.4 : 0.09 + 0.04 * smooth(y, 1.1, ARCH))))
  if (!cargo && y < ARCH) { // the hollow: a flat top with round corners, and sides that spread toward the rim
    const side = (off - spread(y)) * 0.93 + BEND, top = y - ARCH + BEND
    const outside = Math.hypot(Math.max(side, 0), Math.max(top, 0)) + Math.min(Math.max(side, top), 0) - BEND // metres from its edge
    const hollow = 1 - smooth(outside, -0.12, 0)
    r = THREE.MathUtils.lerp(r, Math.min(r, THREE.MathUtils.mapLinear(y, 0.42, 1.55, 1.94, 1.38)), hollow)
  }
  if (y < 0.41) r -= 0.04
  return r
}
function hull(cargo: boolean) {
  const around = 576, up = 200
  const geometry = new THREE.CylinderGeometry(1, 1, 1, around, up, true)
  const p = geometry.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const angle = (1 - (i % (around + 1)) / around) * 360
    const y = BOTTOM + (p.getY(i) + 0.5) * (seamAt(angle) - BOTTOM)
    const r = hullAt(y, angle, cargo)
    const up = Math.max(y, 0.36) // the metal rim covers the rest
    p.setXYZ(i, Math.cos(angle * deg) * r, up, Math.sin(angle * deg) * r)
    geometry.getAttribute('uv').setY(i, (up - BOTTOM) / (SEAM + SLOPE - BOTTOM))
  }
  geometry.computeVertexNormals()
  joinSeam(geometry, around, up)
  return geometry
}

const around = (angle: number, r: number, y: number) => new THREE.Vector3(Math.cos(angle * deg) * r, y, Math.sin(angle * deg) * r)
/** Where the escape engines blow out: two in the hollow of each pod. */
export const escapeNozzles = () => PODS.flatMap((a) => [-4, 4].map((off) => ({ at: around(a + off, 1.62, 1.3), way: around(a + off, 0.45, -1) })))
/** The four thrusters under the nose cap that brake it out of orbit. */
export const brakeNozzles = () => [45, 135, 225, 315].map((a) => ({ at: around(a, 0.88, cutAt(0.88 * Math.sin(a * deg) - 0.1) + 0.04).add(new THREE.Vector3(0, 0, -0.1)), way: around(a, 0.2, 1) }))
/** An opening in the hull: its rim, its middle, and the way out of it. Thrusters blow out at a slant, along the opening. */
function opening(angle: number, up: number, o: Opening, cargo: boolean, slant: boolean, side = 1) {
  const cos = Math.cos(o.turn * deg), sin = Math.sin(o.turn * deg)
  const on = (l: number, w: number) => {
    const x = (o.x + l * cos - w * sin) * side / 100, y = up - (o.y + l * sin + w * cos) / 100, a = angle - x / radiusAt(up) / deg
    return around(a, hullAt(y, a, cargo), y)
  }
  const at = on(0, 0), along = on(o.long, 0).sub(on(-o.long, 0)).normalize()
  const way = along.clone().cross(on(0, o.short).sub(on(0, -o.short))).normalize()
  if (way.dot(at) < 0) way.negate()
  if (slant) way.multiplyScalar(o.short / o.long).addScaledVector(along, Math.sqrt(1 - (o.short / o.long) ** 2))
  return { at, way, rim: Array.from({ length: 48 }, (_, i) => on(o.long * Math.cos(i * 7.5 * deg), o.short * Math.sin(i * 7.5 * deg))) }
}
const thruster = (cluster: number, port: keyof typeof PORTS, cargo = false) => opening(cluster, CLUSTER_UP, PORTS[port], cargo, true, podSide(cluster))

/** The inside of an opening: a wall that narrows and darkens inward, and a flat floor. */
function recess({ at, way, rim }: ReturnType<typeof opening>, depth: number, narrow: number) {
  const n = rim.length, rings = 10, points: THREE.Vector3[] = [], shade: number[] = [], index: number[] = []
  for (let k = 0; k <= rings; k++) for (let i = 0; i < n; i++) {
    const t = k / rings, d = rim[i].clone().sub(at), out = d.dot(way)
    points.push(d.addScaledVector(way, -out).multiplyScalar(THREE.MathUtils.lerp(1, narrow, t ** 1.5)).addScaledVector(way, out * (1 - t) - depth * t).add(at))
    shade.push(...Array(3).fill(1 - 0.85 * t))
    const a = k * n + i, b = k * n + (i + 1) % n
    if (k < rings) index.push(a, b, a + n, b, b + n, a + n)
  }
  const wall = new THREE.BufferGeometry().setFromPoints(points).setAttribute('color', new THREE.Float32BufferAttribute(shade, 3))
  wall.setIndex(index)
  wall.computeVertexNormals()
  const floor = new THREE.BufferGeometry().setFromPoints([at.clone().addScaledVector(way, -depth), ...points.slice(-n)])
  floor.setIndex(rim.flatMap((_, i) => [0, (i + 1) % n + 1, i + 1]))
  floor.setAttribute('normal', new THREE.Float32BufferAttribute(Array(n + 1).fill(way.toArray()).flat(), 3))
  return { wall, floor }
}

const EAST = CLUSTERS.filter((a) => Math.cos(a * deg) > 0), WEST = CLUSTERS.filter((a) => Math.cos(a * deg) < 0)
/** Gas for each way it moves near the station, with its nose to the east. */
export const drift = () => ({
  east: CLUSTERS.map((a) => thruster(a, 'aft')),
  west: brakeNozzles(),
  up: EAST.map((a) => thruster(a, 'pod')),
  down: WEST.map((a) => thruster(a, 'pod')),
})
/** Gas for turning its nose to the east and to the west. */
export const turning = () => [WEST, EAST].map((side) => side.flatMap((a) => [thruster(a, 'pod'), thruster(a, 'aft')]))

let shared: ReturnType<typeof makeParts> | null = null
function makeParts() {
  const white = new THREE.MeshStandardMaterial({ color: 0xe9ebec, roughness: 0.42, metalness: 0.03 })
  const cells = picture(1024, 512, (c) => {
    c.fillStyle = '#07090f'
    c.fillRect(0, 0, 1024, 512)
    for (let i = 0; i < 28; i++) for (let k = 0; k < 14; k++) {
      const v = 14 + Math.random() * 9
      c.fillStyle = `rgb(${v},${v + 3},${v + 15})`
      c.fillRect(i * 36.6 + 2, k * 36.6 + 2, 32.6, 32.6)
    }
    c.fillStyle = 'rgba(150,132,100,.45)'
    for (let k = 1; k < 14; k++) c.fillRect(0, k * 36.6 - 1, 1024, 1)
    c.fillStyle = '#4a4842'
    for (let i = 1; i < 9; i++) c.fillRect(i * 113.8 - 1, 0, 2, 512)
    c.fillStyle = '#7d7462'
    c.fillRect(0, 255, 1024, 3)
  })
  const radiator = picture(1024, 512, (c) => { // the trunk's white half: narrow panels, and an opening beside the fin
    c.fillStyle = '#e9ebec'
    c.fillRect(0, 0, 1024, 512)
    c.fillStyle = 'rgba(90,96,104,.3)'
    for (let i = 1; i < 18; i++) c.fillRect(i * 56.9, 0, 1.5, 512)
    for (const y of [10, 500]) for (let i = 0; i < 72; i++) c.fillRect(i * 14.2, y, 3, 3)
    c.fillStyle = 'rgba(60,66,74,.6)'
    for (const x of [472, 550]) for (let y = 95; y < 500; y += 16) c.fillRect(x, y, 2.5, 2.5) // rivets along the fin
    c.fillStyle = '#dcdfe1'
    c.fillRect(594, 235, 74, 105)
    c.fillStyle = '#17191c'
    c.fill(new Path2D('M609 258H653V295L631 316L609 295Z'))
  })
  const looks = new Map<boolean, THREE.Texture>()
  const canopy = picture(1024, 256, (c) => {
    for (let i = 0; i < 32; i++) {
      c.fillStyle = i % 4 < 2 ? '#e8612c' : '#f1efe9'
      c.fillRect(i * 32, 0, 32, 256)
      c.fillStyle = 'rgba(70,40,30,.25)'
      c.fillRect(i * 32, 0, 2, 256)
    }
    c.fillStyle = 'rgba(40,20,10,.35)'
    for (const y of [40, 96, 160]) c.fillRect(0, y, 1024, 3)
  })
  const tiles = picture(2048, 64, (c) => { // 18 plates around the rim and the heat shield
    c.fillStyle = '#c4c8cc'
    c.fillRect(0, 0, 2048, 64)
    c.fillStyle = 'rgba(60,64,70,.7)'
    for (let i = 0; i < 18; i++) c.fillRect((i + 0.5) * 113.8, 0, 1.5, 64)
    c.fillRect(0, 0, 2048, 3)
  })
  return {
    tiles,
    white, skin: (cargo: boolean) => looks.get(cargo) ?? looks.set(cargo, skin(cargo)).get(cargo)!,
    radiator: new THREE.MeshStandardMaterial({ map: radiator, roughness: 0.45, side: THREE.DoubleSide }), solar: new THREE.MeshStandardMaterial({ map: cells, roughness: 0.25, metalness: 0.4, side: THREE.DoubleSide }),
    cloth: new THREE.MeshStandardMaterial({ map: canopy, roughness: 0.85, side: THREE.DoubleSide }),
    lines: new THREE.LineBasicMaterial({ color: 0xd9d6cc, transparent: true, opacity: 0.75 }),
  }
}

/** One parachute that hangs above its origin. */
function chute(r: number, line: number) {
  const { cloth, lines } = shared!
  const g = new THREE.Group()
  const top = new THREE.SphereGeometry(r, 48, 14, 0, Math.PI * 2, 0.1, Math.PI * 0.46).scale(1, 0.72, 1)
  const p = top.getAttribute('position')
  for (let i = 0; i < p.count; i++) { // the panels bulge between the seams
    const x = p.getX(i), z = p.getZ(i), k = 1 + 0.03 * Math.abs(Math.sin(Math.atan2(z, x) * 12)) * (Math.hypot(x, z) / r)
    p.setXYZ(i, x * k, p.getY(i), z * k)
  }
  top.computeVertexNormals()
  add(g, top, cloth, 0, line)
  const ends: number[] = []
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2
    ends.push(0, 0, 0, Math.cos(a) * r, line, Math.sin(a) * r)
  }
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(ends, 3)), lines))
  return g
}

/** Builds Dragon with its heat shield at height `y`. Returns a function that poses its moving parts. */
export function buildDragon(group: THREE.Object3D, y: number, cargo: boolean): (s: State | null, dt: number) => void {
  const { white, solar, radiator, skin, tiles } = (shared ??= makeParts())
  const body = new THREE.Group()
  body.position.y = y
  body.name = 'dragon'
  group.add(body)

  const paint = new THREE.MeshStandardMaterial({ map: skin(cargo), alphaTest: 0.5, roughness: 0.42, metalness: 0.03 })
  const capPaint = white.clone()
  add(body, hull(cargo), paint)
  add(body, shell(16, (angle, k) => { const y = BOTTOM + k * 0.304; return [wallAt(y, angle) + 0.006, y] }), new THREE.MeshStandardMaterial({ map: tiles, color: cargo ? 0xffffff : 0x54575c, roughness: 0.32, metalness: cargo ? 0.9 : 0.5 })) // the rim: bare metal, or coated like the hollows
  const shade = (...light: number[]) => { // how much of the sky's light gets in, from the bottom up
    const t = new THREE.DataTexture(new Uint8Array(light.flatMap((n) => [n, n, n, 255])), 1, light.length)
    t.magFilter = t.minFilter = THREE.LinearFilter
    t.needsUpdate = true
    return t
  }
  const shield = new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.8, aoMap: shade(0) })
  add(body, lathe([[0.001, -0.16], [0.8, -0.12], [1.4, -0.03], [1.75, 0.05], [1.87, BOTTOM]]), shield)

  // Thrusters and windows, set into the hull
  const brakes = brakeNozzles().map(({ at, way }) => {
    const rim = Array.from({ length: 48 }, (_, i) => new THREE.Vector3(at.x + 0.11 * Math.cos(i * 7.5 * deg), 0, at.z + 0.11 * Math.sin(i * 7.5 * deg)))
    for (const p of [at, ...rim]) p.y = cutAt(p.z)
    return { at, way: way.normalize(), rim }
  })
  const bores = [
    ...CLUSTERS.flatMap((a) => (['pod', 'hatch', 'aft'] as const).map((port) => recess(thruster(a, port, cargo), 0.3, 0.12))),
    ...brakes.map((b) => recess(b, 0.12, 0.85)),
  ]
  add(body, mergeGeometries(bores.map((b) => b.wall)), new THREE.MeshStandardMaterial({ color: 0x6b7076, roughness: 0.34, metalness: 0.85, vertexColors: true, side: THREE.DoubleSide }))
  add(body, mergeGeometries(bores.map((b) => b.floor)), new THREE.MeshBasicMaterial({ color: 0x040506, side: THREE.DoubleSide }))
  if (!cargo) {
    const frames = WINDOWS.map((a) => recess(opening(a, WINDOW_UP, WINDOW, false, false), 0.045, 0.96))
    add(body, mergeGeometries(frames.map((w) => w.wall)), new THREE.MeshStandardMaterial({ color: 0x9a9fa3, roughness: 0.6, vertexColors: true, side: THREE.DoubleSide }))
    add(body, mergeGeometries(frames.map((w) => w.floor)), new THREE.MeshStandardMaterial({ color: 0x14181b, roughness: 0.12, metalness: 0.15, side: THREE.DoubleSide }))
  }

  // Under the cap, from NASA's photos of the approach: a white wall with the four thrusters sunk in it, and the docking ring around the forward hatch
  const flat = (points: THREE.Vector3[]) => points.map((p) => new THREE.Vector2(p.x, -p.z))
  const wall = new THREE.Shape(flat(Array.from({ length: 96 }, (_, i) => around(i * 3.75, wallAt(seamAt(i * 3.75), i * 3.75) * 0.985, 0))))
  wall.holes.push(new THREE.Path().absarc(0, 0, 0.7, 0, Math.PI * 2), ...brakes.map(({ rim }) => new THREE.Path(flat(rim))))
  const front = new THREE.ShapeGeometry(wall, 48).rotateX(-Math.PI / 2)
  const p = front.getAttribute('position')
  for (let i = 0; i < p.count; i++) p.setY(i, cutAt(p.getZ(i)))
  front.computeVertexNormals()
  add(body, front, white)
  const DOCK = SEAM + 0.37 // the face that meets the station
  const FLOOR = SEAM - 0.05 // the hatch, at the bottom of the ring
  const plain = new THREE.MeshStandardMaterial({ color: 0xa5a49b, roughness: 0.5, metalness: 0.3 })
  const seal = new THREE.MeshStandardMaterial({ color: 0x8a2a1c, roughness: 0.6 })
  add(body, lathe([[0.74, SEAM - 0.3], [0.74, DOCK - 0.02], [0.72, DOCK], [0.62, DOCK - 0.02], [0.62, FLOOR]]), metal)
  add(body, new THREE.TorusGeometry(0.68, 0.012, 8, 72).rotateX(Math.PI / 2), seal, 0, DOCK)
  add(body, new THREE.CircleGeometry(0.62, 48).rotateX(-Math.PI / 2), dark, 0, FLOOR)
  add(body, lathe([[0.45, 0], [0.45, 0.05], [0.42, 0.07], [0.001, 0.07]]), plain, 0, FLOOR)
  add(body, mergeGeometries([
    ...Array.from({ length: 12 }, (_, i) => box(0.05, 0.1, 0.12).translate(0.745, DOCK - 0.1, 0).rotateY((i * 30 + 15) * deg)), // latches around the ring
    tube(0.14, 0.02, 0.14, 32).translate(0, FLOOR + 0.075, 0), // the hatch's window, two rails and handle
    ...[-1, 1].map((k) => box(0.05, 0.03, 0.42).translate(k * 0.29, FLOOR + 0.08, 0)), box(0.2, 0.04, 0.05).translate(0.06, FLOOR + 0.09, 0.26),
  ]), dark)
  add(body, mergeGeometries([90, 210, 330].map((a) => box(0.2, 0.12, 0.09).translate(0, FLOOR + 0.07, 0.54).rotateY((90 - a) * deg))), metal)
  const petal = new THREE.Shape([[-0.27, 0], [0.27, 0], [0.1, 0.32], [-0.1, 0.32]].map(([x, y]) => new THREE.Vector2(x, y)))
  add(body, mergeGeometries([30, 150, 270].map((a) => new THREE.ExtrudeGeometry(petal, { depth: 0.025, bevelEnabled: false }).rotateX(-0.8).translate(0, DOCK - 0.04, 0.58).rotateY((90 - a) * deg))), plain)

  // The cap swings open on the side away from the hatch
  const cap = new THREE.Group()
  const hinge = new THREE.Vector3(0, seamAt(270), -radiusAt(seamAt(270)))
  cap.position.copy(hinge)
  const inCap = (geometry: THREE.BufferGeometry) => geometry.translate(0, -hinge.y, -hinge.z)
  add(cap, inCap(nose()), capPaint)
  add(cap, inCap(nose(0.96)), new THREE.MeshStandardMaterial({ color: 0xb9bdc2, roughness: 0.8, side: THREE.BackSide })).receiveShadow = false // the shadows are too coarse in here, they come out ragged
  const edge = new THREE.CatmullRomCurve3(Array.from({ length: 48 }, (_, i) => around(i * 7.5, wallAt(seamAt(i * 7.5), i * 7.5), seamAt(i * 7.5))), true)
  add(cap, inCap(new THREE.TubeGeometry(edge, 144, 0.007, 6, true)), dark)
  add(body, new THREE.TubeGeometry(edge, 144, 0.02, 6, true).scale(0.96, 1, 0.96), seal) // the red seal, seen once the cap is open
  const grip = new THREE.Vector3(0, 3.76, wallAt(3.76, HATCH) - 0.008)
  add(cap, inCap(box(0.2, 0.12, 0.03).rotateX(-0.55).translate(0, grip.y, grip.z)), metal)
  add(cap, inCap(box(0.13, 0.05, 0.034).rotateX(-0.55).translate(0, grip.y, grip.z)), new THREE.MeshStandardMaterial({ color: 0x5c6167, roughness: 0.5, metalness: 0.6 }))
  const shelf = wallAt(4, 0) * 0.94 // inside the cap: a ring and a cover, above the docking ring when it is closed
  add(cap, inCap(lathe([[0.5, 4.03], [0.5, 4], [shelf, 4]])), white).receiveShadow = false
  add(cap, inCap(new THREE.CircleGeometry(0.5, 48).rotateX(Math.PI / 2).translate(0, 4.03, 0)), dark)
  add(cap, inCap(mergeGeometries([-0.1, 0.1].map((x) => box(0.07, 0.86, 0.07).rotateX(0.42).translate(x, 3.5, -0.93)))), dark) // the hinge and its arm
  add(body, mergeGeometries([box(0.36, 0.08, 0.26).rotateX(-0.21).translate(0, cutAt(-0.96) + 0.03, -0.96), tube(0.05, 0.36, 0.05, 16).rotateZ(Math.PI / 2).translate(0, hinge.y + 0.03, hinge.z + 0.06)]), dark)
  body.add(cap)

  // Trunk: solar cells on one half, white radiators on the other
  const trunk = new THREE.Group()
  trunk.name = 'trunk'
  const half = (from: number) => new THREE.CylinderGeometry(1.86, 1.84, TRUNK + 0.06, 48, 1, true, from, Math.PI).translate(0, (0.06 - TRUNK) / 2, 0)
  add(trunk, half(Math.PI / 2), solar)
  add(trunk, half(-Math.PI / 2), radiator)
  add(trunk, new THREE.CylinderGeometry(1.78, 1.78, TRUNK + 0.06, 48, 1, true), new THREE.MeshStandardMaterial({ color: 0x6f757c, roughness: 0.7, side: THREE.BackSide, aoMap: shade(255, 50) }), 0, (0.06 - TRUNK) / 2)
  // Rings that close the gap between the walls, and cover the shield's edge: the sun shows there, too close to the wall for its shadow
  add(trunk, mergeGeometries([[1.775, 1.85, -TRUNK], [1.6, 1.79, -0.03]].map(([from, to, h]) => new THREE.RingGeometry(from, to, 72).rotateX(Math.PI / 2).translate(0, h, 0))), dark)
  add(trunk, new THREE.TorusGeometry(1.86, 0.02, 8, 72).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8a3a24, roughness: 0.7 }), 0, 0.07)
  add(trunk, mergeGeometries([[0, 1.865], [-TRUNK, 1.845]].map(([h, r]) => new THREE.TorusGeometry(r, 0.022, 8, 72).rotateX(Math.PI / 2).translate(0, h, 0))), dark)
  const fin = new THREE.Shape([[0, -0.5], [0.04, -0.5], [0.68, -1.7], [0.68, -3.33], [0.6, -3.42], [0, -3.42]].map(([a, b]) => new THREE.Vector2(a, b)))
  const blade = (angle: number, off: number) => new THREE.ExtrudeGeometry(fin, { depth: 0.05, bevelEnabled: false }).translate(1.82, 0, off).rotateY(-angle * deg)
  const cells = new THREE.MeshStandardMaterial({ color: 0x0b0d14, roughness: 0.3, metalness: 0.4 })
  add(trunk, mergeGeometries([blade(0, 0), blade(180, -0.05), ...(cargo ? [] : [blade(HATCH, -0.05), blade(HATCH, 0)])]), white) // white toward the hatch, solar cells on the other face
  add(trunk, mergeGeometries([blade(0, -0.05), blade(180, 0), ...(cargo ? [] : [blade(HATCH + 180, -0.05), blade(HATCH + 180, 0)])]), cells)
  // The arm that feeds the capsule from the trunk, beside the hatch. It leaves with the trunk.
  const side = new THREE.Shape([[1.72, 0.86], [1.84, 0.86], [1.92, 0.76], [2.06, 0.34], [2.07, -0.05], [1.97, -0.3], [1.86, -0.3]].map(([r, h]) => new THREE.Vector2(r, h)))
  add(trunk, new THREE.ExtrudeGeometry(side, { depth: 0.26, bevelSize: 0.04, bevelThickness: 0.05, bevelSegments: 4 }).translate(0, 0, -0.13).rotateY(-(HATCH - 26) * deg), white)
  add(trunk, new RoundedBoxGeometry(0.2, 0.2, 0.46, 4, 0.08).translate(1.91, -0.3, 0).rotateY(-(HATCH - 26) * deg), white)
  body.add(trunk)

  const small = [-1, 1].map((k) => { const c = chute(3, 15); c.rotation.z = k * 0.13; return c })
  const main = [45, 135, 225, 315].map((a) => { const c = chute(9.5, 34); c.rotation.set(Math.sin(a * deg) * 0.29, 0, -Math.cos(a * deg) * 0.29); return c })
  const lines = new THREE.Group()
  lines.position.set(0, 2.8, 0)
  lines.add(...small, ...main)
  body.add(lines)
  for (const c of [...small, ...main]) c.visible = false

  let gone = 0 // seconds since the trunk left
  let floating = 0 // seconds in the water
  let burnt = 0
  return (s, dt) => {
    const open = s ? smooth(s.door, 0, 1) : 0
    cap.rotation.x = -open * 1.95
    gone = !s || s.trunk ? 0 : gone + dt
    trunk.visible = !s || (s.escaped ? gone < 8 : s.trunk && s.phase !== 'reentry' && s.phase !== 'splashdown') // dropped in orbit, it burns up: see Satellites
    trunk.position.y = -(1.2 * gone + 0.4 * gone ** 2)
    trunk.rotation.x = 0.04 * gone ** 2
    shield.aoMapIntensity = 0.75 * (1 - Math.min(1, gone)) // dark at the end of the trunk, in the open without it
    if (!s) return
    burnt = s.phase === 'splashdown' && !s.escaped ? 1 : s.phase === 'reentry' && !s.escaped ? Math.max(burnt, clamp((60_000 - s.y) / 30_000, 0, 1)) : 0
    const sooty = 1 - 0.3 * burnt
    shield.color.setRGB(1 - 0.75 * burnt, 1 - 0.81 * burnt, 1 - 0.85 * burnt)
    paint.color.setRGB(sooty, sooty * (1 - 0.05 * burnt), sooty * (1 - 0.12 * burnt))
    capPaint.color.setRGB(0.81 * sooty, 0.83 * sooty * (1 - 0.05 * burnt), 0.84 * sooty * (1 - 0.12 * burnt))
    floating = s.result?.ok && s.phase === 'splashdown' ? floating + dt : 0
    body.position.y = y - 0.75 * smooth(floating, 0, 1.2) + (floating > 1 ? 0.12 * Math.sin(floating * 1.6) : 0)
    body.rotation.z = floating ? 0.06 * Math.sin(floating * 1.1) : 0
    const falling = smooth(floating, 0.2, 7) // let go, and sink to one side
    const show = (list: THREE.Group[], on: boolean, share: number) => {
      for (const c of list) {
        c.visible = on && falling < 1
        const wide = Math.max(0.08, share) * (1 - 0.5 * falling)
        c.scale.set(wide, (1.12 - 0.12 * share) * (1 - 0.75 * falling), wide)
      }
    }
    show(small, s.chutes === 1, clamp(s.chuteAge / 1.5, 0, 1))
    show(main, s.chutes === 2, clamp(s.chuteAge / 7, 0, 1) ** 1.5)
    lines.rotation.z = -falling * 1.1
  }
}

/** Dragon alone, or on Falcon's upper stage after the booster has left. */
export function buildDragonRocket(id: 'upper' | 'dragon', cargo: boolean): Rocket {
  const booster = new THREE.Group(), upper = new THREE.Group()
  const v = VEHICLES[id]
  const moving = buildDragon(booster, id === 'upper' ? ON_TOP : 0, cargo)
  const glow = new THREE.MeshBasicMaterial({ color: 0x000000 })
  if (id === 'upper') {
    buildStage(booster, 0, !cargo)
    add(booster, new THREE.CircleGeometry(0.5, 20).rotateX(Math.PI / 2), glow, 0, 0.8).castShadow = false
  }
  let burn = 0
  return {
    id, booster, upper, stackLength: v.length, upperNozzle: { y: 0, r: 1.3 }, finTips: [], swivel: 0,
    pose(s, dt) {
      booster.position.set(s.x - Math.sin(s.tilt) * v.ref, s.y - Math.cos(s.tilt) * v.ref, 0)
      booster.rotation.z = -s.tilt
      burn = s.result ? burn * Math.exp(-dt * WIND_DOWN) : s.power
      glow.color.setRGB(burn * 4, burn * 2.6, burn * 1.6)
      if (id === 'upper') swing(booster, (this.swivel += (s.gimbal * SWIVEL.upper - this.swivel) * (1 - Math.exp(-dt * 6))))
      moving(id === 'dragon' ? s : null, dt)
    },
  }
}

/** The upper stage with the end of its engine at height `y`. */
export function buildStage(group: THREE.Object3D, y: number, crew: boolean) {
  const { white } = (shared ??= makeParts())
  const tank = ON_TOP - TRUNK - 3
  add(group, lathe([[1.75, 3.3], [1.83, 3]]), dark, 0, y)
  add(group, tube(1.83, tank), white, 0, y + 3 + tank / 2)
  add(group, mergeGeometries([-1, 1].map((side) => box(0.46, 0.6, 0.5).translate(0, 2.7, side * 1.45))), dark, 0, y) // the boxes that hold its thrusters, out of sight until the stages part
  addNozzles(group, turners('upper').flat(), MOUTH.upper, y)
  if (crew) { // NASA's marks, on a clear sheet around the tank
    const marks = picture(512, 2048, (c) => {
      c.translate(256, 0)
      c.save(); c.translate(0, 800); c.rotate(-Math.PI / 2); c.scale(10.5, 10.5); worm(c); c.restore()
      c.translate(0, 1690); c.scale(3.9, 3.9); badge(c)
    })
    const wide = (2 * tank / 8) / 1.83
    add(group, new THREE.CylinderGeometry(1.838, 1.838, tank, 24, 1, true, (90 - HATCH - 30) * deg - wide / 2, wide), new THREE.MeshStandardMaterial({ map: marks, transparent: true, roughness: 0.42 }), 0, y + 3 + tank / 2).castShadow = false
  }
  add(group, new THREE.CircleGeometry(1.8, 48).rotateX(Math.PI / 2), dark, 0, y + 3.05)
  add(group, mergeGeometries([4.2, 8.4, 11.9].map((h) => new THREE.TorusGeometry(1.835, 0.014, 6, 64).rotateX(Math.PI / 2).translate(0, h, 0))), metal, 0, y)
  addSwivelling(group, 'merlinVacuum', engineLayout('upper'), y)
}

/** The space station. Its origin is the port Dragon flies to, on the west end; the hub runs east.
 * The two wheels turn around the hub, which stays still for the docking: see `turnStation`. */
export function buildStation() {
  const { white } = (shared ??= makeParts())
  const group = new THREE.Group()
  const plates = (c: CanvasRenderingContext2D) => { // rows of plates of all lengths, a few of them darker
    c.fillStyle = '#a3a7ab'
    c.fillRect(0, 0, 1024, 256)
    for (let k = 0; k < 4; k++) for (let x = 0; x < 1024;) {
      const long = Math.min(1024 - x, 48 + Math.floor(Math.random() * 5) * 32)
      const v = Math.random() < 0.1 ? 150 : 194 + Math.random() * 14
      c.fillStyle = `rgb(${v},${v + 1},${v + 3})`
      c.fillRect(x + 0.75, k * 64 + 0.75, long - 1.5, 62.5)
      x += long
    }
  }
  const windows = [0, 1].flatMap((row) => Array.from({ length: 32 }, (_, i) => ({ x: i * 32 + 7, y: 62 + row * 84, lit: Math.random() < 0.72, warm: Math.random() < 0.8 })))
  const tiled = (map: THREE.Texture, times: number) => {
    map.wrapS = THREE.RepeatWrapping
    map.repeat.x = times
    return map
  }
  const hull = (times: number) => new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.4, map: tiled(picture(1024, 256, plates), times) })
  const lit = (times: number) => new THREE.MeshStandardMaterial({
    roughness: 0.5, metalness: 0.4, emissive: 0xffffff, emissiveIntensity: 1.6,
    map: tiled(picture(1024, 256, (c) => {
      plates(c)
      c.fillStyle = '#14171b'
      for (const row of [0, 1]) c.fillRect(0, 54 + row * 84, 1024, 64)
    }), times),
    emissiveMap: tiled(picture(1024, 256, (c) => {
      c.fillStyle = '#000'
      c.fillRect(0, 0, 1024, 256)
      for (const w of windows) if (w.lit) {
        c.fillStyle = w.warm ? '#ffcf8a' : '#bfe4ff'
        c.fillRect(w.x, w.y, 18, 48)
      }
    }), times),
  })
  const gold = new THREE.MeshStandardMaterial({ color: 0xa8772f, roughness: 0.55, metalness: 0.35 })
  const lamp = new THREE.MeshBasicMaterial({ color: 0x3cc4ff })
  /** Bands turned around the hub's axis, one for each pair of [radius, x], with sharp edges between them. */
  const bands = (points: [number, number][], sides = 48) =>
    mergeGeometries(points.slice(1).map((p, i) => new THREE.LatheGeometry([points[i], p].map(([r, x]) => new THREE.Vector2(r, x)), sides).rotateZ(-Math.PI / 2)))

  // The port: a ring with its three petals on a dark, slanted cone
  add(group, lathe([[0.5, 0.05], [0.72, 0], [0.82, 0.05], [0.82, 0.6], [0.7, 0.62]]).rotateZ(-Math.PI / 2), white)
  add(group, new THREE.CircleGeometry(0.6, 40).rotateY(-Math.PI / 2), dark, 0.2)
  const target = new THREE.Mesh(mergeGeometries([new THREE.RingGeometry(0.39, 0.42, 48), new THREE.PlaneGeometry(0.68, 0.07), new THREE.PlaneGeometry(0.07, 0.68)]).rotateY(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf1f4f5 })) // to aim at in the docking view
  target.name = 'target'
  target.position.x = 0.18
  group.add(target)
  add(group, mergeGeometries([90, 210, 330].map((a) => box(0.34, 0.06, 0.4).translate(-0.12, 0.56, 0).rotateX(a * deg))), metal)
  add(group, lathe([[0.82, 0.6], [0.95, 0.7], [0.95, 1.2], [1.35, 2.7], [1.35, 3]]).rotateZ(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.75 }))
  add(group, mergeGeometries([0.7, 1.2, 2.7].map((x) => new THREE.TorusGeometry(x < 2 ? 0.97 : 1.36, 0.05, 8, 48).rotateY(Math.PI / 2).translate(x, 0, 0))), metal)

  // The hub, wide where the wheels turn on it
  add(group, bands([[1.35, 3], [3.2, 4.8]]), white)
  add(group, bands([[3.2, 4.8], [3.2, 10.5]]), lit(2))
  add(group, bands([[3.2, 10.5], [2.1, 12], [2.1, 18], [4.2, 19.6], [4.2, 26.4], [2.1, 28], [2.1, 35.5], [3.2, 36.5], [3.2, 41.5], [2.1, 42.5], [2.1, 52], [3, 53], [3, 58], [1.4, 60], [0.001, 60]]), hull(2))
  add(group, mergeGeometries([6.2, 9.2, 13.5, 16.5, 30, 33.5, 45, 50].map((x, i) => new THREE.TorusGeometry(i < 2 ? 3.22 : 2.12, 0.09, 8, 48).rotateY(Math.PI / 2).translate(x, 0, 0))), metal)
  add(group, mergeGeometries(Array.from({ length: 48 }, (_, i) => { // tanks, boxes and pipes along the narrow parts
    const [from, long] = [[12.4, 5.2], [28.4, 6.8], [43, 8.6]][i % 3]
    const size = 0.5 + Math.random() * 1.3
    return box(size, 0.3 + Math.random() * 0.5, 0.4 + Math.random() * 0.8).translate(from + size / 2 + Math.random() * (long - size), 2.2, 0).rotateX(Math.random() * Math.PI * 2)
  })), metal)
  add(group, mergeGeometries(Array.from({ length: 12 }, (_, i) => new THREE.SphereGeometry(0.09, 10, 8).translate(4.1, 2.62, 0).rotateX(i * 30 * deg))), lamp).castShadow = false // around the port

  /** A wheel with windows on its rim and both faces, `r` metres to the middle of the rim. */
  const wheel = (name: string, at: number, r: number, wide: number, spokes: number, hub: number) => {
    const turning = new THREE.Group()
    turning.name = name
    turning.position.x = at
    const high = wide * 0.72, half = wide / 2, cut = wide / 6
    const out = r + high / 2, inn = r - high / 2, times = Math.round(r / 2.2)
    add(turning, mergeGeometries([bands([[out, cut - half], [out, half - cut]], 160), bands([[out - cut, half], [inn + cut, half]], 160), bands([[inn + cut, -half], [out - cut, -half]], 160)]), lit(times))
    add(turning, mergeGeometries([bands([[out, half - cut], [out - cut, half]], 160), bands([[inn + cut, half], [inn, half - cut], [inn, cut - half], [inn + cut, -half]], 160), bands([[out - cut, -half], [out, cut - half]], 160)]), hull(times))
    const long = inn - hub + 0.4, middle = hub - 0.2 + long / 2, thick = wide * 0.24
    const turned = (g: THREE.BufferGeometry, i: number) => g.rotateX((i * 2 * Math.PI) / spokes)
    const each = (make: () => THREE.BufferGeometry) => mergeGeometries(Array.from({ length: spokes }, (_, i) => turned(make(), i)))
    add(turning, each(() => mergeGeometries([box(thick, long, thick).translate(0, middle, 0), box(thick * 2, thick, thick * 2).translate(0, inn - thick / 2, 0), box(thick * 2, thick, thick * 2).translate(0, hub + thick / 2, 0)])), white)
    add(turning, each(() => mergeGeometries([-1, 1].flatMap((x) => [-1, 1].map((z) => box(0.12, long, 0.12).translate(x * thick, middle, z * thick))))), metal) // rails for the lifts
    add(turning, each(() => mergeGeometries([-1, 1].map((x) => box(0.04, long * 0.8, thick * 0.16).translate(x * (thick / 2 + 0.02), middle, 0)))), lamp).castShadow = false
    group.add(turning)
  }
  wheel('wheel', 23, 27, 6, 4, 4.2)
  wheel('counter', 39, 15, 4, 3, 3.2)

  // Solar wings at the far end, turned a little to show from the port and from the side
  const wing = picture(1024, 256, (c) => {
    c.fillStyle = '#6b4a1f'
    c.fillRect(0, 0, 1024, 256)
    for (let i = 0; i < 64; i++) for (let k = 0; k < 8; k++) {
      c.fillStyle = `hsl(${222 + Math.random() * 10}, 38%, ${13 + Math.random() * 5}%)`
      c.fillRect(i * 16 + 1, k * 32 + 1.5, 14, 29)
    }
  })
  const cells = new THREE.MeshStandardMaterial({ map: wing, roughness: 0.35, metalness: 0.35, side: THREE.DoubleSide })
  const wings = [45, 135, 225, 315].map((a) => (g: THREE.BufferGeometry) => g.rotateY(40 * deg).rotateX(a * deg).translate(55.5, 0, 0))
  add(group, mergeGeometries(wings.flatMap((put) => [put(box(0.4, 31, 0.4).translate(0, 18, 0)), ...[7, 20, 33].map((y) => put(box(9.4, 0.3, 0.3).translate(0, y, 0)))])), gold)
  add(group, mergeGeometries(wings.flatMap((put) => [-2.5, 2.5].map((x) => put(new THREE.PlaneGeometry(26, 4.4).rotateZ(Math.PI / 2).translate(x, 20, 0))))), cells)
  return group
}

/** Turns the station's wheels, `time` in seconds. */
export function turnStation(station: THREE.Object3D, time: number) {
  station.getObjectByName('wheel')!.rotation.x = time * 0.08
  station.getObjectByName('counter')!.rotation.x = time * -0.12
}
