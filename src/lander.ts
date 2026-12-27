// Starship HLS and the fuel depot, from SpaceX's renders. Heights are metres above the skirt.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { add, addEngines, box, dark, engineBay, engineLayout, lathe, metal, SHIP_EXIT, shipHull, solar, tube } from './rockets.ts'
import { deg } from './vehicles.ts'

const paint = new THREE.MeshStandardMaterial({ color: 0xe6e7e6, roughness: 0.5, metalness: 0.02 })
const line = new THREE.MeshStandardMaterial({ color: 0x9a9da0, roughness: 0.6 })
const lit = new THREE.MeshStandardMaterial({ color: 0x221d14, emissive: 0xffe2ad, emissiveIntensity: 1.5 })

const BAND = { low: 31, high: 33.3 } // the black band with the landing engines
const LIFT = -24 // degrees around the hull: the elevator, turned a little away from the camera
const LEG = { top: 6.6, out: 3.3, down: 2 } // the feet stand this far outside and below the hull
const SMALL = 24 // landing engines

/** Puts a part on the hull, `angle` degrees from the side that faces the camera. */
const onHull = (g: THREE.BufferGeometry, r: number, angle: number, y: number) => g.translate(0, y, r).rotateY(angle * deg)

/** Where the landing engines' flames start, and which way they go. */
export const smallNozzles = (r: number) => Array.from({ length: SMALL }, (_, i) => {
  const a = (LIFT + (i + 0.5) * (360 / SMALL)) * deg
  return { at: new THREE.Vector3(Math.sin(a) * (r + 0.25), 31.55, Math.cos(a) * (r + 0.25)), way: new THREE.Vector3(Math.sin(a) * 0.35, -0.94, Math.cos(a) * 0.35) }
})

/** The thrusters that push the ship east, west, up and down: gas leaves the other way. */
export const pushers = (r: number) => {
  const spot = (x: number, y: number, z: number, wx: number, wy: number) => ({ at: new THREE.Vector3(x, y, z), way: new THREE.Vector3(wx, wy, 0) })
  const side = (k: number) => [spot(k * r, 7, 0, k, 0), spot(k * r, 36, 0, k, 0)]
  const along = (y: number, k: number) => [-1, 1].map((x) => spot(x * (r + 0.2), y, 0, x * 0.15, k))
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

/** Builds the lander on `group`, standing on y = L. Returns what moves the legs: 0 folded, 1 out. */
export function buildLander(group: THREE.Group, r: number, L: number): (open: number) => void {
  add(group, lathe([[r, 0], ...shipHull(0.02, 52)]), paint, 0, L)
  // Weld lines, and the frames of the cabin doors
  const seams = [8.6, 14.2, 19.8, 25.4, 38].map((y) => new THREE.TorusGeometry(r + 0.005, 0.018, 4, 96).rotateX(Math.PI / 2).translate(0, y, 0))
  add(group, mergeGeometries(seams), line, 0, L)

  // Black band, open where the elevator passes
  const gap = 9 * deg, start = LIFT * deg + gap / 2
  const band = new THREE.CylinderGeometry(r + 0.05, r + 0.05, BAND.high - BAND.low, 90, 1, true, start, Math.PI * 2 - gap)
  add(group, band.translate(0, (BAND.low + BAND.high) / 2, 0), dark, 0, L)
  const bells = Array.from({ length: SMALL }, (_, i) => onHull(tube(0.42, 0.75, 0.2, 16).rotateX(-0.35), r + 0.12, LIFT + (i + 0.5) * (360 / SMALL), 31.9))
  add(group, mergeGeometries(bells), metal, 0, L)

  // Cabin windows, the hatch with its lamp, and the elevator's rails
  const windows = Array.from({ length: 11 }, (_, i) => onHull(box(0.5, 1.05, 0.06), shipHull(41, 41.1)[0][0] - 0.01, LIFT - 14 + i * 9, 41))
  add(group, mergeGeometries(windows), lit, 0, L)
  const frame = (w: number, h: number, angle: number, y: number) => [
    onHull(box(w, 0.05, 0.05), r, angle, y), onHull(box(w, 0.05, 0.05), r, angle, y + h),
    onHull(box(0.05, h, 0.05), r, angle - w / 2 / r / deg, y + h / 2), onHull(box(0.05, h, 0.05), r, angle + w / 2 / r / deg, y + h / 2),
  ]
  add(group, mergeGeometries([...frame(2.5, 2.9, LIFT, 34.2), ...frame(2.6, 1.2, LIFT + 52, 36.6)]), line, 0, L)
  add(group, onHull(box(0.7, 0.12, 0.2), r, LIFT, 37.4), lit, 0, L)
  add(group, mergeGeometries([-1, 1].map((side) => onHull(box(0.09, 32, 0.12), r, LIFT + side * 5, 18.2))), metal, 0, L)
  add(group, mergeGeometries([onHull(box(1, 0.1, 1.1), r + 0.5, LIFT, 2.2), onHull(box(1, 1.1, 0.06), r + 1, LIFT, 2.7)]), metal, 0, L) // the elevator's platform

  // Black foot with four tall panels, one behind each leg
  add(group, new THREE.CylinderGeometry(r + 0.04, r + 0.04, 0.9, 72, 1, true).translate(0, 0.45, 0), dark, 0, L)
  const panels = [0, 1, 2, 3].map((k) => {
    const shape = new THREE.CylinderGeometry(r + 0.045, r + 0.045, 6.6, 14, 1, true, -0.3, 0.6)
    const p = shape.getAttribute('position')
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { // narrower at the top
      const a = Math.atan2(p.getX(i), p.getZ(i)) * 0.62
      p.setXYZ(i, Math.sin(a) * (r + 0.045), p.getY(i), Math.cos(a) * (r + 0.045))
    }
    return shape.translate(0, 0.9 + 3.3, 0).rotateY((45 + k * 90) * deg)
  })
  add(group, mergeGeometries(panels), dark, 0, L)

  // Refuelling port on the side that meets the depot
  const port = (g: THREE.BufferGeometry, x: number) => g.rotateZ(Math.PI / 2).translate(r + x, 20, 0)
  add(group, mergeGeometries([port(tube(0.8, 0.3, 0.8, 28), 0.1), port(tube(0.45, 0.5, 0.45, 20), 0.2)]), metal, 0, L)

  const layout = engineLayout('hls')
  engineBay(group, r, L, 3.4, 12)
  addEngines(group, 'raptor', layout.slice(0, 3), L + SHIP_EXIT)
  addEngines(group, 'raptorVacuum', layout.slice(3), L + 0.05)

  const legs = [0, 1, 2, 3].map((k) => {
    const leg = new THREE.Group()
    leg.position.y = L
    leg.rotation.y = -(45 + k * 90) * deg // its own +x points out
    group.add(leg)
    const main = add(leg, tube(0.2, 1, 0.16, 12), dark)
    const braces = [-1, 1].map((side) => ({ side, bar: add(leg, tube(0.11, 1, 0.11, 8), dark) }))
    const foot = add(leg, tube(0.75, 0.2, 0.5, 20), dark)
    return { main, braces, foot }
  })
  return (open) => {
    const foot = new THREE.Vector3(r + 0.3 + open * (LEG.out - 0.3), 0.35 - open * (LEG.down + 0.25), 0)
    for (const leg of legs) {
      stretch(leg.main, new THREE.Vector3(r + 0.15, LEG.top, 0), foot)
      for (const { side, bar } of leg.braces) stretch(bar, new THREE.Vector3(r * 0.93, 0.5, side * 1.7), foot)
      leg.foot.position.copy(foot).setY(foot.y - 0.02)
    }
  }
}

/** The fuel depot: a ship that stays in orbit, with solar wings and a port toward the lander. Its origin is the foot of the hull. */
export function buildDepot(r: number) {
  const group = new THREE.Group()
  add(group, lathe([[r, 0], ...shipHull(0.02, 52)]), paint)
  const rings = [1, 9, 17, 25, 33, 38].map((y) => new THREE.TorusGeometry(r + 0.01, 0.07, 6, 72).rotateX(Math.PI / 2).translate(0, y, 0))
  add(group, mergeGeometries(rings), metal)
  add(group, mergeGeometries([2.2, 35.4].map((y) => new THREE.CylinderGeometry(r + 0.03, r + 0.03, 1.8, 72, 1, true).translate(0, y, 0))), dark)
  engineBay(group, r, 0, 3.4, 12)
  addEngines(group, 'raptorVacuum', engineLayout('hls').slice(3), 0.05)
  // Solar wings toward and away from the camera, so they never hide the port
  for (const side of [-1, 1]) {
    add(group, tube(0.15, 3, 0.15, 10).rotateX(Math.PI / 2), metal, 0, 27, side * (r + 1.4))
    for (let i = 0; i < 4; i++) add(group, box(0.08, 6, 3.6), solar, 0, 27, side * (r + 4.6 + i * 3.8))
  }
  const port = (g: THREE.BufferGeometry, x: number) => g.rotateZ(Math.PI / 2).translate(-r - x, 20, 0)
  add(group, mergeGeometries([port(tube(0.6, 1.3, 0.6, 28), 0.6), port(new THREE.TorusGeometry(0.85, 0.12, 8, 32).rotateX(Math.PI / 2), 1.2)]), metal)
  const lamps = [-1, 1].map((side) => box(0.15, 0.22, 0.22).translate(-r - 0.05, 20 + side * 1.6, 0))
  add(group, mergeGeometries(lamps), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 3, 0.9) }))
  return group
}
