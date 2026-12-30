// An astronaut in SpaceX's launch suit, strapped into a Dragon seat. Shapes and markings follow NASA's photos of Crew-1, Crew-3 and Crew-10.
// Origin between the hips, +y toward the head, +z the way they face.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { worm } from './capsule.ts'
import { deg } from './vehicles.ts'

export const paint = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
export const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
/** A rounded bar between two points. */
export function limb(a: THREE.Vector3, b: THREE.Vector3, r: number, round = 16) {
  const way = b.clone().sub(a)
  return new THREE.CapsuleGeometry(r, way.length(), round / 4, round)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), way.clone().normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
}
export const slab = (w: number, h: number, d: number, r = 0.03) => new RoundedBoxGeometry(w, h, d, 3, r)
export const both = (part: (side: number) => THREE.BufferGeometry[]) => [-1, 1].flatMap(part)
export function put(parent: THREE.Object3D, parts: THREE.BufferGeometry[], material: THREE.Material) {
  const mesh = new THREE.Mesh(mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p)), material) // rounded boxes have no index
  parent.add(mesh)
  return mesh
}

/** The flag on the left half, NASA's worm on the right. */
function badges() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const c = canvas.getContext('2d')!
  for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#f3f3f1' : '#b3273a'; c.fillRect(0, (i * 64) / 13, 128, 5) }
  c.fillStyle = '#2b3566'
  c.fillRect(0, 0, 54, 34.5)
  c.fillStyle = '#fff'
  for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) c.fillRect(4 + x * 8.5, 4 + y * 6.5, 2.5, 2.5)
  c.fillStyle = '#e8e8e6'
  c.fillRect(128, 0, 128, 64)
  c.translate(192, 32)
  worm(c)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}
/** Shows one half of the badges, mirrored if asked. */
function half(geometry: THREE.BufferGeometry, from: number, mirror = false) {
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setX(i, from + (mirror ? 1 - uv.getX(i) : uv.getX(i)) / 2)
  return geometry
}

const PEOPLE = [[0x8d5a3c, 0x17110e], [0xe0b196, 0x5a3b24], [0xc48a66, 0x1d1613], [0xe6bda4, 0x8a6a45]] // skin and hair
let shared: ReturnType<typeof materials> | undefined
const materials = () => ({
  white: paint(0xe6e6e3, 0.72), hard: paint(0xf0f1f2, 0.22), fabric: paint(0x4a4d52, 0.9), boot: paint(0x2c2e33, 0.62), black: paint(0x121316, 0.85), seam: paint(0x6d7176, 0.8),
  dome: paint(0x8f98a6, 0.16, 0.2), shell: paint(0xdfe1e3, 0.35), carbon: paint(0x15171a, 0.4, 0.2), steel: paint(0xa4a9af, 0.35, 0.8), marks: new THREE.MeshStandardMaterial({ map: badges(), roughness: 0.8 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x9fb4d0, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.3, envMapIntensity: 5, depthWrite: false }),
})

/** Returns the parts that move: the head, and the arms from the shoulders. */
export function buildAstronaut(parent: THREE.Object3D, who: number) {
  const m = (shared ??= materials())

  // Seat: a white shell with black cushions, wings beside the helmet, and a frame under the legs
  const back = new THREE.Shape([[-0.15, -0.14], [0.15, -0.14], [0.27, 0.12], [0.285, 0.52], [0.2, 0.7], [0.18, 0.93], [0.1, 1], [-0.1, 1], [-0.18, 0.93], [-0.2, 0.7], [-0.285, 0.52], [-0.27, 0.12]].map(([x, y]) => new THREE.Vector2(x, y)))
  const bevel = { bevelSize: 0.02, bevelThickness: 0.025, bevelSegments: 4 }
  put(parent, [new THREE.ExtrudeGeometry(back, { depth: 0.04, ...bevel }).translate(0, 0, -0.27),
    ...both((k) => [slab(0.035, 0.42, 0.2, 0.016).rotateX(-0.12).translate(k * 0.285, 0.2, -0.13), slab(0.045, 0.1, 0.46, 0.02).rotateX(-0.2).translate(k * 0.285, 0.03, 0.1)])], m.shell)
  put(parent, [new THREE.ExtrudeGeometry(back, { depth: 0.03, ...bevel }).scale(0.9, 0.95, 1).translate(0, 0.02, -0.2), slab(0.46, 0.09, 0.46).rotateX(-0.36).translate(0, -0.07, 0.12), slab(0.26, 0.24, 0.06).translate(0, 0.78, -0.16),
    ...both((k) => [slab(0.05, 0.27, 0.17, 0.022).rotateY(-k * 0.3).translate(k * 0.185, 0.77, -0.09), slab(0.05, 0.02, 0.36, 0.008).rotateX(-0.2).translate(k * 0.285, 0.09, 0.1)])], m.black)
  put(parent, [...both((k) => [limb(v(k * 0.2, 0.06, 0.36), v(k * 0.2, -0.3, 0.7), 0.014)]), slab(0.42, 0.03, 0.17, 0.012).rotateX(0.75).translate(0, -0.3, 0.74), limb(v(-0.2, -0.1, 0.51), v(0.2, -0.1, 0.51), 0.012)], m.carbon)

  // Suit
  const thigh = (k: number) => [v(k * 0.095, 0.045, 0.03), v(k * 0.12, 0.2, 0.42)] as const
  put(parent, [limb(v(0, 0.12, 0), v(0, 0.38, 0), 0.16).scale(1.14, 1, 0.84), limb(v(-0.135, 0.455, -0.005), v(0.135, 0.455, -0.005), 0.08),
    ...both((k) => [limb(...thigh(k), 0.083), limb(v(k * 0.12, 0.2, 0.42), v(k * 0.122, 0.12, 0.49), 0.081)])], m.white)
  const neck = new THREE.LatheGeometry([[0.13, 0.485], [0.112, 0.525], [0.1, 0.56], [0.097, 0.62]].map(([r, y]) => new THREE.Vector2(r, y)), 32).scale(1.05, 1, 0.95)
  put(parent, [neck, ...both((k) => [limb(v(k * 0.158, 0.1, -0.01), v(k * 0.165, 0.33, -0.02), 0.035), // panels down the sides, and inside the thighs
    limb(v(k * 0.055, 0.06, 0.06), v(k * 0.07, 0.17, 0.34), 0.055)])], m.fabric)
  // The seam across the chest, and the quilting over the knees
  const chest = [v(-0.112, 0.505, 0.07), v(-0.088, 0.45, 0.112), v(-0.05, 0.372, 0.136), v(0.05, 0.372, 0.136), v(0.088, 0.45, 0.112), v(0.112, 0.505, 0.07)]
  put(parent, chest.slice(1).map((p, i) => limb(chest[i], p, 0.0075, 8)), m.fabric)
  put(parent, both((k) => [0.72, 0.84, 0.96].map((t) => {
      const [a, b] = thigh(k), way = b.clone().sub(a), at = a.clone().addScaledVector(way, t)
      return new THREE.TorusGeometry(0.0825, 0.0025, 6, 32).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, 0, 1), way.normalize())).translate(at.x, at.y, at.z)
    })), m.seam)
  put(parent, both((k) => [limb(v(k * 0.122, 0.1, 0.5), v(k * 0.125, -0.13, 0.67), 0.069), new THREE.TorusGeometry(0.07, 0.008, 8, 32).rotateX(0.94).translate(k * 0.1228, 0.06, 0.53), // knee-high boots
    limb(v(k * 0.126, -0.18, 0.7), v(k * 0.13, -0.09, 0.82), 0.047)]), m.boot)
  put(parent, both((k) => [slab(0.044, 0.3, 0.012, 0.005).rotateX(-0.1).rotateZ(-k * 0.2).translate(k * 0.075, 0.32, 0.142), slab(0.044, 0.1, 0.012, 0.005).rotateX(-0.75).translate(k * 0.106, 0.49, 0.095), slab(0.044, 0.012, 0.2, 0.005).translate(k * 0.112, 0.534, -0.03), limb(v(0, 0.15, 0.145), v(k * 0.2, 0.05, -0.02), 0.013, 8)]), m.black) // harness
  put(parent, [tubeAlong([v(-0.12, 0.2, 0.24), v(-0.2, 0.22, 0.24), v(-0.25, 0.1, 0.14), v(-0.24, -0.08, 0.05)], 0.014)], m.carbon) // air and power, from the seat to the right thigh
  put(parent, [slab(0.06, 0.06, 0.02, 0.006).translate(0, 0.17, 0.142), slab(0.05, 0.03, 0.05, 0.008).translate(-0.125, 0.205, 0.24)], m.steel)
  put(parent, [half(new THREE.PlaneGeometry(0.05, 0.025), 0.5).translate(0.0, 0.345, 0.137)], m.marks)

  // Helmet: the clear visor runs from the chin over the crown, in a thick white rim. Under it a grey dome, and the face.
  const head = new THREE.Group()
  head.position.set(0, 0.715, 0.01)
  const open = 66 * deg, tip = 52 * deg // half of the opening, and how far it leans forward from straight up
  const egg = (g: THREE.BufferGeometry) => g.rotateX(tip).scale(0.94, 1.08, 1.08)
  const R = 0.15
  put(head, [egg(new THREE.SphereGeometry(R, 40, 28, 0, Math.PI * 2, open, Math.PI - open)), egg(new THREE.TorusGeometry(R * Math.sin(open), 0.0135, 12, 56).rotateX(Math.PI / 2).translate(0, R * Math.cos(open), 0))], m.hard)
  put(head, [egg(new THREE.TorusGeometry(R * Math.sin(open) - 0.014, 0.004, 8, 56).rotateX(Math.PI / 2).translate(0, R * Math.cos(open) + 0.004, 0)), slab(0.034, 0.024, 0.02, 0.004).rotateX(0.5).translate(0, -0.108, 0.115),
    ...both((k) => [new THREE.CylinderGeometry(0.009, 0.009, 0.006, 16).rotateZ(Math.PI / 2).translate(k * 0.139, -0.035, 0.03)])], m.black)
  put(head, [new THREE.SphereGeometry(0.132, 32, 24, 0, Math.PI * 2, 60 * deg, 120 * deg).rotateX(82 * deg).scale(0.93, 1.05, 1.02)], m.dome)
  const [skin, hair] = PEOPLE[who % PEOPLE.length]
  put(head, [new THREE.SphereGeometry(0.092, 24, 18).scale(0.86, 1.14, 1).translate(0, -0.012, 0.022), limb(v(0, 0.014, 0.106), v(0, -0.014, 0.113), 0.0075, 8), slab(0.034, 0.006, 0.01, 0.002).translate(0, -0.052, 0.104)], paint(skin, 0.6))
  put(head, [new THREE.SphereGeometry(0.097, 24, 14, 0, Math.PI * 2, 0, 66 * deg).rotateX(-0.35).scale(0.9, 1.14, 1).translate(0, -0.012, 0.018), ...both((k) => [slab(0.022, 0.0035, 0.006, 0.0015).translate(k * 0.029, 0.03, 0.106), new THREE.SphereGeometry(0.0045, 10, 8).scale(1.3, 1, 1).translate(k * 0.029, 0.013, 0.105)])], paint(hair, 0.8))
  put(head, [egg(new THREE.SphereGeometry(R * 0.995, 40, 20, 0, Math.PI * 2, 0, open))], m.glass)
  parent.add(head)

  // Arms, from the shoulders: dark patches with the flag, elbows and forearm panels, and gloves with fingers
  const arms = new THREE.Group()
  arms.position.set(0, 0.455, 0)
  const shoulder = (k: number) => v(k * 0.205, 0, 0), elbow = (k: number) => v(k * 0.25, -0.24, 0.09), wrist = (k: number) => v(k * 0.17, -0.2, 0.33)
  put(arms, both((k) => [limb(shoulder(k), elbow(k), 0.062), limb(elbow(k), wrist(k), 0.052)]), m.white)
  const sleeve = (k: number, r: number, from: number, to: number, wide: number) => { // a patch on the outside of the upper arm
    const a = shoulder(k), way = elbow(k).sub(a), at = a.clone().addScaledVector(way, (from + to) / 2)
    return new THREE.CylinderGeometry(r, r, way.length() * (to - from), 20, 1, true, k * 90 * deg - wide / 2, wide).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, -1, 0), way.normalize()))
      .translate(at.x, at.y, at.z)
  }
  put(arms, both((k) => {
    const w = wrist(k), aim = w.clone().sub(elbow(k)).normalize(), palm = w.clone().addScaledVector(aim, 0.075)
    return [sleeve(k, 0.0645, 0.02, 0.62, 2.5), limb(elbow(k).add(v(k * 0.012, -0.012, -0.012)), elbow(k).add(v(k * 0.01, 0.012, 0.04)), 0.05), limb(elbow(k).lerp(w, 0.35).add(v(k * 0.024, -0.008, 0)), elbow(k).lerp(w, 0.85).add(v(k * 0.024, -0.008, 0)), 0.032),
      limb(w.clone().addScaledVector(aim, 0.02), palm, 0.037), limb(palm.clone().add(v(-k * 0.03, 0.012, -0.025)), palm.clone().add(v(-k * 0.052, 0.012, 0.03)), 0.0125, 8),
      ...[-1.5, -0.5, 0.5, 1.5].flatMap((f) => { // each finger bends once, over the knee
        const root = palm.clone().add(v(f * 0.019, 0.006, 0.02)), joint = root.clone().addScaledVector(aim, 0.045).add(v(0, -0.004, 0))
        return [limb(root, joint, 0.0112, 8), limb(joint, joint.clone().addScaledVector(aim, 0.022).add(v(0, -0.026, 0)), 0.0105, 8)]
      })]
  }), m.fabric)
  put(arms, both((k) => { const w = wrist(k), aim = w.clone().sub(elbow(k)).normalize(); return [limb(w.clone().addScaledVector(aim, -0.012), w.clone().addScaledVector(aim, 0.012), 0.044)] }), m.boot) // cuffs
  put(arms, both((k) => [half(sleeve(k, 0.0658, 0.2, 0.44, 1.35), 0, k > 0)]), m.marks) // stars to the front
  parent.add(arms)
  return { head, arms }
}

const tubeAlong = (points: THREE.Vector3[], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, r, 10)
