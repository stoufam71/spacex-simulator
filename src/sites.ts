// Launch sites, landing pad and catch tower. x is east, the camera usually looks from +z.
import * as THREE from 'three'
import { buildMoonSite } from './moonScene.ts'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { buildFalconPad } from './falconPad.ts'
import { buildStarshipPad } from './starshipPad.ts'
import { ARMS_Y, TOWER_X, VEHICLES, type VehicleId } from './vehicles.ts'

export const steel = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.6, metalness: 0.6 })
export const black = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.6, metalness: 0.5 })
export const white = new THREE.MeshStandardMaterial({ color: 0xd9dcdd, roughness: 0.6 })
const concrete = new THREE.MeshStandardMaterial({ color: 0x8f8d88, roughness: 0.95 })
const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.16, 0.1).multiplyScalar(4) })

export const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)
export const tube = (r: number, h: number, x = 0, y = 0, z = 0, r2 = r) => new THREE.CylinderGeometry(r2, r, h, 28).translate(x, y, z)

export function beam(a: THREE.Vector3, b: THREE.Vector3, w: number) {
  const g = new THREE.BoxGeometry(w, a.distanceTo(b), w)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
  return g.applyQuaternion(q).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
}

/** Square truss column with cross bracing. */
export function truss(half: number, height: number, bay: number, w: number) {
  const parts: THREE.BufferGeometry[] = []
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => [x * half, z * half])
  for (const [x, z] of corners) parts.push(box(w * 1.8, height, w * 1.8, x, height / 2, z))
  for (let y = 0; y < height - 0.1; y += bay)
    corners.forEach(([x, z], i) => {
      const [nx, nz] = corners[(i + 1) % 4]
      const top = Math.min(height, y + bay)
      parts.push(beam(new THREE.Vector3(x, top, z), new THREE.Vector3(nx, top, nz), w))
      parts.push(beam(new THREE.Vector3(x, y, z), new THREE.Vector3(nx, top, nz), w * 0.7))
      parts.push(beam(new THREE.Vector3(nx, y, nz), new THREE.Vector3(x, top, z), w * 0.7))
    })
  return mergeGeometries(parts)
}

export function mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry | THREE.BufferGeometry[], material: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(Array.isArray(geometry) ? mergeGeometries(geometry) : geometry, material)
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = true
  parent.add(m)
  return m
}

function padTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const c = canvas.getContext('2d')!
  c.fillStyle = '#77756f'
  c.fillRect(0, 0, 1024, 1024)
  for (let i = 0; i < 9000; i++) {
    const g = 95 + Math.random() * 50
    c.fillStyle = `rgba(${g},${g},${g - 6},.28)`
    c.fillRect(Math.random() * 1024, Math.random() * 1024, 2 + Math.random() * 14, 2 + Math.random() * 9)
  }
  const burn = c.createRadialGradient(512, 512, 20, 512, 512, 330)
  burn.addColorStop(0, 'rgba(22,20,18,.75)')
  burn.addColorStop(1, 'rgba(22,20,18,0)')
  c.fillStyle = burn
  c.fillRect(0, 0, 1024, 1024)
  c.lineWidth = 26
  c.strokeStyle = '#e9e6da'
  c.beginPath(); c.arc(512, 512, 470, 0, 7); c.stroke()
  c.strokeStyle = '#e0a63a'
  c.beginPath(); c.arc(512, 512, 250, 0, 7); c.stroke()
  c.strokeStyle = '#e9e6da'
  c.lineWidth = 34
  for (const [x, y] of [[1, 1], [1, -1]]) {
    c.beginPath(); c.moveTo(512 - 130 * x, 512 - 130 * y); c.lineTo(512 + 130 * x, 512 + 130 * y); c.stroke()
  }
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function tankFarm(parent: THREE.Object3D, x: number, z: number, count: number) {
  const tanks: THREE.BufferGeometry[] = [], fittings: THREE.BufferGeometry[] = []
  const rows = Math.ceil(count / 4)
  for (let i = 0; i < count; i++) {
    const tx = x + (i % 4) * 15, tz = z - Math.floor(i / 4) * 16
    tanks.push(tube(5, 21, tx, 13, tz), new THREE.SphereGeometry(5, 24, 12, 0, 7, 0, Math.PI / 2).scale(1, 0.4, 1).translate(tx, 23.5, tz))
    fittings.push(tube(5.15, 2, tx, 1.7, tz), tube(5.08, 0.25, tx, 9, tz), tube(5.08, 0.25, tx, 16.5, tz), tube(0.35, 1.6, tx, 26, tz))
    fittings.push(box(0.12, 23, 0.12, tx - 0.4, 12.5, tz + 5.4), box(0.12, 23, 0.12, tx + 0.4, 12.5, tz + 5.4)) // ladder
    for (let y = 2; y < 24; y += 1.1) fittings.push(box(0.8, 0.1, 0.1, tx, y, tz + 5.4))
    fittings.push(tube(0.3, 3).rotateX(Math.PI / 2).translate(tx + 2.5, 2.2, tz + 6))
  }
  for (let r = 0; r < rows; r++) fittings.push(tube(0.5, 58).rotateZ(Math.PI / 2).translate(x + 22.5, 2.2, z - r * 16 + 7.4))
  const depth = rows * 16 + 6, mid = z - ((rows - 1) * 16) / 2
  mesh(parent, [box(66, 0.7, depth, x + 22.5, 0.35, mid), box(66, 2.2, 0.6, x + 22.5, 1.1, mid + depth / 2), box(66, 2.2, 0.6, x + 22.5, 1.1, mid - depth / 2),
    box(0.6, 2.2, depth, x - 10.5, 1.1, mid), box(0.6, 2.2, depth, x + 55.5, 1.1, mid)], concrete)
  mesh(parent, tanks, new THREE.MeshStandardMaterial({ color: 0xc3c7c9, roughness: 0.55 }))
  mesh(parent, fittings, steel)
}

function scrub(parent: THREE.Object3D, keepClear: (x: number, z: number) => boolean, near: (x: number, z: number) => boolean) {
  const count = 5200
  // A clump of lobes reads as a shrub, a single ball does not.
  const clump = (lobes: number, detail: number) => mergeGeometries(Array.from({ length: lobes }, (_, i) => {
    const lobe = new THREE.IcosahedronGeometry(0.42 + (i % 3) * 0.1, detail)
    lobe.setAttribute('normal', lobe.getAttribute('position').clone()) // round shading, however few faces
    lobe.normalizeNormals()
    return lobe.translate(Math.cos(i * 2.4) * 0.55, 0.15 + (i % 2) * 0.32, Math.sin(i * 2.4) * 0.55)
  }))
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 })
  const close: [THREE.Matrix4, THREE.Color][] = [], distant: typeof close = []
  const q = new THREE.Quaternion()
  for (let i = 0; i < count; i++) {
    let x = 0, z = 0
    do {
      x = -2300 + Math.random() * 2850
      z = -1500 + Math.random() ** 1.3 * 2500
    } while (keepClear(x, z) || Math.abs(z - 95) < 14)
    const size = 0.8 + Math.random() ** 3 * 4
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 7)
    ;(near(x, z) ? close : distant).push([
      new THREE.Matrix4().compose(new THREE.Vector3(x, size * 0.1, z), q, new THREE.Vector3(size, size * (0.6 + Math.random() * 0.5), size)),
      new THREE.Color().setHSL(0.2 + Math.random() * 0.08, 0.32, 0.09 + Math.random() * 0.08)])
  }
  const bushes = new THREE.Group()
  // Far bushes are a few pixels wide and outside the shadow map, so they get few faces and no shadow.
  for (const [list, shape] of [[close, clump(6, 1)], [distant, clump(3, 0)]] as const) {
    const kind = new THREE.InstancedMesh(shape, material, list.length)
    list.forEach(([m, color], i) => { kind.setMatrixAt(i, m); kind.setColorAt(i, color) })
    kind.castShadow = list === close
    bushes.add(kind)
  }
  parent.add(bushes)
  return bushes
}

export interface Site {
  group: THREE.Group
  /** close: 0 arms open, 1 arms closed under the catch pins. back: 0 pad holds the rocket, 1 pad has let go. */
  update(close: number, back: number, time: number): void
  /** Leaves out what is too far below to see, from the heights of the camera and the rocket. */
  hide(eye: number, rocket: number): void
}

export function buildSite(id: VehicleId): Site {
  if (id === 'hls') return buildMoonSite()
  const group = new THREE.Group()
  const v = VEHICLES[id]
  const lights: THREE.Mesh[] = []
  const beacon = (x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 8), lamp)
    m.position.set(x, y, z)
    lights.push(m)
    group.add(m)
  }

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.55 }))
  ground.receiveShadow = true
  ground.renderOrder = -10
  // The sky shader paints the ground, so this only writes depth: it hides whatever is below.
  const floor = new THREE.Mesh(ground.geometry, new THREE.MeshBasicMaterial({ colorWrite: false }))
  floor.renderOrder = -500
  floor.position.y = -0.05
  group.add(ground, floor)
  if (id === 'upper' || id === 'dragon') return { group, update() {}, hide(eye) { group.visible = eye < 40_000 } } // open sea

  let arms: THREE.Group[] = []
  let release: ((back: number) => void) | null = null
  if (id === 'falcon') {
    release = buildFalconPad(group)
    for (const [x, z] of [[-62, -48], [62, -48], [0, -78]]) {
      mesh(group, truss(3.2, 98, 9, 0.35), steel, x, 0, z)
      mesh(group, tube(0.25, 28, x, 112, z), white)
      beacon(x, 127, z)
    }
    tankFarm(group, 95, -70, 8)
    // Hangar, at the end of the pad's rails
    mesh(group, [box(95, 26, 44, -230, 13, 0)], white)
    mesh(group, [box(95.6, 5, 44.6, -230, 21, 0), box(1, 17, 24, -182.4, 8.5, 0)], black)
    mesh(group, [tube(0.9, 46, 150, 23, 30), new THREE.SphereGeometry(8, 24, 16).scale(1, 0.8, 1).translate(150, 50, 30)], white)

    mesh(group, new THREE.CylinderGeometry(43, 44, 0.5, 96),
      [concrete, new THREE.MeshStandardMaterial({ map: padTexture(), roughness: 0.92 }), concrete], v.target.x, 0.05, 0)
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      beacon(v.target.x + Math.cos(a) * 46, 0.8, Math.sin(a) * 46)
      lights[lights.length - 1].scale.setScalar(0.55)
    }
    mesh(group, [box(30, 9, 16, -1330, 4.5, -90), box(12, 16, 12, -1300, 8, -90)], white)
  } else {
    mesh(group, truss(6, 146, 11, 0.75), black, TOWER_X, 0, 0)
    mesh(group, [box(3.4, 146, 3.4, TOWER_X - 2, 73, 0), box(13, 1, 13, TOWER_X, 146, 0), tube(0.3, 14, TOWER_X, 153, 0)], steel)
    beacon(TOWER_X, 160.5, 0)

    const armY = ARMS_Y
    release = buildStarshipPad(group, armY)
    mesh(group, [box(3, 13, 15, TOWER_X + 6.5, armY - 4, 0), box(15, 9, 3, TOWER_X, armY - 4, 7.4), box(15, 9, 3, TOWER_X, armY - 4, -7.4)], steel)
    arms = [-1, 1].map((side) => {
      const arm = new THREE.Group()
      arm.position.set(TOWER_X + 7.5, armY, side * 6.2)
      const parts: THREE.BufferGeometry[] = [box(30, 0.9, 1.7, 15, -0.45, 0), box(27, 0.8, 1.3, 13.5, -7, 0)]
      for (let i = 0; i < 6; i++) {
        parts.push(beam(new THREE.Vector3(i * 4.6, -7, 0), new THREE.Vector3(i * 4.6 + 2.3, -0.8, 0), 0.6))
        parts.push(beam(new THREE.Vector3(i * 4.6 + 2.3, -0.8, 0), new THREE.Vector3(i * 4.6 + 4.6, -7, 0), 0.6))
      }
      parts.push(tube(0.9, 11, 0, -4, 0), box(1, 7.4, 1.6, 29.4, -4, 0)) // hinge post and end plate
      mesh(arm, parts, black)
      mesh(arm, box(17, 0.35, 1.5, 18, 0.17, -side * 0.87), new THREE.MeshStandardMaterial({ color: 0xb98a2a, roughness: 0.6 }))
      group.add(arm)
      return arm
    })
    tankFarm(group, 75, -80, 12)
    // Assembly buildings, with wall seams and a dark band under the roof
    mesh(group, [box(70, 62, 48, -420, 31, -130), box(52, 48, 44, -345, 24, -130)], new THREE.MeshStandardMaterial({ color: 0xb4b8ba, roughness: 0.7 }))
    const seams: THREE.BufferGeometry[] = []
    for (const [x, w, h, d] of [[-420, 70, 62, 48], [-345, 52, 48, 44]]) {
      seams.push(box(w + 0.6, 4, d + 0.6, x, h - 5, -130), box(w + 1, 0.8, d + 1, x, h + 0.2, -130))
      for (let y = 8; y < h - 8; y += 8) seams.push(box(w + 0.2, 0.25, d + 0.2, x, y, -130))
      for (let k = -w * 0.375; k < w / 2; k += w / 8) seams.push(box(0.3, h, d + 0.3, x + k, h / 2, -130))
      for (let k = -d / 3; k < d / 2 - 1; k += d / 6) seams.push(box(w + 0.3, h, 0.3, x, h / 2, -130 + k))
    }
    mesh(group, seams, steel)
    mesh(group, [box(26, 52, 1, -420, 26, -105.6), box(22, 38, 1, -345, 19, -107.6)], black)
  }

  const camera = (x: number, z: number) => z > 0 && z < 560 && Math.abs(x - (z * 170) / 430) < 40 + z * 0.3 // the ground camera's line of sight
  const bushes = scrub(group, (x, z) => camera(x, z) || camera(x - v.target.x, z) || (Math.abs(x) < 240 && Math.abs(z) < 170) || Math.hypot(x - v.target.x, z) < 75 || (x < -160 && x > -480 && z < 40 && z > -190),
    (x, z) => Math.min(Math.hypot(x, z - 150), Math.hypot(x - v.target.x, z - 150)) < 450)

  return {
    group,
    hide(eye, rocket) {
      group.visible = eye < 40_000
      bushes.visible = eye < 8_000
      ground.visible = rocket < 900 // above that no shadow reaches the ground
    },
    update(close, back, time) {
      release?.(back)
      arms.forEach((arm, i) => (arm.rotation.y = (i ? -1 : 1) * 0.62 * (1 - close)))
      const on = Math.sin(time * 3) > -0.2
      for (const m of lights) m.visible = on
    },
  }
}
