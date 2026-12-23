// Rocket models, built from code. A model's origin is the bottom of the booster, +y points to the nose.
import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import type { State } from './sim.ts'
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
const nozzle = new THREE.MeshStandardMaterial({ color: 0x5b5450, roughness: 0.4, metalness: 0.9, side: THREE.DoubleSide })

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

const bell = (r: number, h: number) =>
  lathe([[r * 0.32, 0], [r * 0.3, -h * 0.12], [r * 0.55, -h * 0.35], [r * 0.82, -h * 0.68], [r, -h]])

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

// Falcon's landing leg, in metres from its hinge
const LEG = { length: 9.2, open: 2.02, strutTop: 5.6, strutEnd: 8.3, stages: 5, stage: 2.6 }

/** The leg's outer shell: wide at the hinge, narrow at the foot, curved to lie flat on a hull of radius r. */
function legShell(r: number) {
  const rows = 20, across = 12
  const points: number[] = [], index: number[] = []
  const ring = across * 2
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const end = j === 0 || j === rows ? 0.02 : 1 // closes both ends
    const half = THREE.MathUtils.lerp(1.05, 0.3, t ** 0.85) * end
    const thick = THREE.MathUtils.lerp(0.34, 0.2, t) * end
    for (let i = 0; i < ring; i++) {
      const outer = i <= across
      const u = outer ? (i / across) * 2 - 1 : 1 - ((i - across) / across) * 2
      const z = u * half
      const hull = Math.sqrt(r * r - z * z) - r
      points.push(hull + (outer ? thick * (1 - Math.abs(u) ** 3) : 0), t * LEG.length, z)
      if (j < rows) {
        const a = j * ring + i, b = j * ring + ((i + 1) % ring)
        index.push(a, a + ring, b, b, a + ring, b + ring)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  g.setIndex(index)
  return toCreasedNormals(g, 0.7)
}

/** Rails and ribs on the leg's inner side, hidden against the hull until it opens. */
function legFrame() {
  const rail = (y0: number, z0: number, y1: number, z1: number, w: number) => {
    const g = box(w, Math.hypot(y1 - y0, z1 - z0), w)
    return g.rotateX(Math.atan2(z1 - z0, y1 - y0)).translate(-0.16, (y0 + y1) / 2, (z0 + z1) / 2)
  }
  const half = (y: number) => THREE.MathUtils.lerp(0.78, 0.14, y / LEG.length)
  const parts = [-1, 1].map((side) => rail(0, side * half(0), LEG.length - 0.2, side * half(LEG.length), 0.16))
  for (const y of [1.4, 3, 4.6, 6.2]) parts.push(rail(y, -half(y), y, half(y), 0.1), rail(y, -half(y), y + 1.6, half(y + 1.6), 0.07))
  return mergeGeometries(parts)
}

export interface Rocket {
  id: VehicleId
  booster: THREE.Group
  upper: THREE.Group
  stackLength: number
  upperNozzle: { y: number; r: number }
  pose(s: State, dt: number): void
}

interface Flap { mesh: THREE.Object3D; side: number; end: number }

/** Starship, standing on y = L. Its tiled belly faces +x. */
function buildShip(group: THREE.Group, r: number, L: number): Flap[] {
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
  add(group, tube(r, 38), ship, 0, L + 19)
  add(group, lathe(nose(r, S, 14)), ship)
  add(group, new THREE.CylinderGeometry(r + 0.07, r + 0.07, 37.6, 48, 1, true, 0, Math.PI), tiles, 0, L + 19.2)
  add(group, lathe(nose(r, S, 14, 0.07), 0, Math.PI), tiles)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const wide = i % 2 === 0
    add(group, bell(wide ? 1.1 : 0.62, wide ? 2.6 : 1.7), nozzle, Math.cos(a) * (wide ? 2.7 : 1), L + 0.9, Math.sin(a) * (wide ? 2.7 : 1))
  }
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
  return flaps
}

export function buildRocket(id: VehicleId): Rocket {
  const v = VEHICLES[id]
  const booster = new THREE.Group()
  const upper = new THREE.Group()
  const L = v.length
  const r = v.radius
  const fins: THREE.Object3D[] = []
  const legs: { hinge: THREE.Object3D; foot: THREE.Object3D; strut: THREE.Object3D }[] = []
  let flaps: Flap[] = []
  let deploy = 0
  let lean = 1 // share of the tilt left after touchdown, as the rocket settles onto its legs

  const layout = engineLayout(id)
  const small = id === 'falcon'
  const er = small ? 0.46 : 0.62
  const eh = small ? 1.3 : 1.9
  const engines = new THREE.InstancedMesh(bell(er, eh), nozzle, layout.length)
  const glowMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const glows = new THREE.InstancedMesh(new THREE.CircleGeometry(er * 0.9, 20).rotateX(Math.PI / 2), glowMaterial, layout.length)
  const at = new THREE.Matrix4()
  layout.forEach(([x, z], i) => engines.setMatrixAt(i, at.makeTranslation(x, eh, z)))
  engines.castShadow = true
  glows.frustumCulled = engines.frustumCulled = false
  booster.add(engines, glows)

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
    fins.push(hinge)
    if (!small && angle) add(pivot, box(1.4, 0.4, 1.6), metal, 1, -0.6) // hardpoint: the arms take the weight here
  }

  if (small) {
    const hull = new THREE.MeshStandardMaterial({ map: white(0.75), roughness: 0.45, metalness: 0.05 })
    add(booster, tube(r, L - 9), hull, 0, 1.2 + (L - 9) / 2)
    add(booster, tube(r + 0.02, 7.8), dark, 0, L - 3.9)
    add(booster, tube(r + 0.12, 1.5, r + 0.05), dark, 0, 1.3)
    add(booster, box(0.35, L - 10, 0.5), dark, 0, L / 2 - 1, r)
    const leg = new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.5, metalness: 0.2 })
    const shell = legShell(r)
    const frame = legFrame()
    for (let i = 0; i < 4; i++) {
      const pivot = mount((i * Math.PI) / 2 + Math.PI / 4, 1.2, r + 0.08)
      const hinge = new THREE.Group()
      add(hinge, shell, leg)
      add(hinge, frame, dark)
      add(pivot, tube(0.13, 1.9, 0.13, 16).rotateX(Math.PI / 2), metal, -0.05) // hinge pin
      add(pivot, box(0.3, 0.7, 0.55), dark, -0.1, LEG.strutTop) // strut mount

      // The foot turns on its ankle: flat against the leg when folded, flat on the pad when open.
      const foot = new THREE.Group()
      foot.position.y = LEG.length
      add(foot, tube(0.62, 0.08, 0.62, 32), metal, 0, -0.26)
      add(foot, tube(0.6, 0.14, 0.24, 32), dark, 0, -0.15)
      add(foot, tube(0.13, 0.62, 0.13, 16).rotateX(Math.PI / 2), metal)
      hinge.add(foot)
      pivot.add(hinge)

      // Telescoping strut: each stage slides out of the one before
      const strut = new THREE.Group()
      strut.position.set(-0.1, LEG.strutTop, 0)
      for (let k = 0; k < LEG.stages; k++) {
        const w = 0.2 - k * 0.025
        const stage = add(strut, tube(w, LEG.stage, w, 20).translate(0, LEG.stage / 2, 0), k % 2 ? dark : metal)
        add(stage, tube(w + 0.025, 0.12, w + 0.025, 20), metal, 0, LEG.stage - 0.06) // collar
      }
      pivot.add(strut)
      legs.push({ hinge, foot, strut })
    }

    const clean = new THREE.MeshStandardMaterial({ map: white(0), roughness: 0.38, metalness: 0.05 })
    add(upper, tube(r, 11.5), clean, 0, L + 5.75)
    add(upper, bell(1.35, 3.4), nozzle, 0, L + 0.4)
    add(upper, tube(r, 1.6, 2.6), clean, 0, L + 12.3)
    add(upper, tube(2.6, 6.2), clean, 0, L + 16.2)
    add(upper, lathe(nose(2.6, L + 19.3, 6.8)), clean)
    add(upper, box(0.05, 12.8, 0.12), dark, 0, L + 19.2, 2.6)
  } else if (id === 'ship') {
    flaps = buildShip(booster, r, 0)
    // Catch pins, level with the arms
    for (const side of [-1, 1]) add(booster, tube(0.3, 1.6, 0.3, 16).rotateX(Math.PI / 2), metal, 0, 38, side * (r + 0.6))
  } else {
    const hull = steel(39)
    const top = L - 3.6 // the tank ends here, the open hot-staging truss stands on it
    add(booster, tube(r, top - 1.9), hull, 0, 1.9 + (top - 1.9) / 2)
    add(booster, tube(r + 0.06, 0.5), dark, 0, 2.15)
    add(booster, lathe(nose(r - 0.1, top, 1.5)), metal)
    const struts = Array.from({ length: 36 }, (_, i) => {
      const slant = Math.atan2(0.8, 3.4) * (i % 2 ? 1 : -1)
      return tube(0.13, Math.hypot(0.8, 3.4), 0.13, 10).rotateX(slant).translate(r - 0.2, 0, 0).rotateY(((i + 0.5) / 36) * Math.PI * 2)
    })
    add(booster, mergeGeometries(struts), metal, 0, L - 1.8)
    for (const y of [L - 0.15, top + 0.1]) add(booster, new THREE.TorusGeometry(r - 0.15, 0.17, 10, 72).rotateX(Math.PI / 2), metal, 0, y)
    for (const a of [0.9, Math.PI - 0.9, Math.PI + 0.9, -0.9]) add(mount(a, 14, r), box(1.1, 24, 1.7), hull)

    flaps = buildShip(upper, r, L)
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
    pose(s, dt) {
      const landed = small && s.phase === 'landing' && s.result?.ok
      lean = landed ? lean * Math.exp(-dt * 3) : 1
      place(booster, s.x, s.y, s.tilt * lean)
      if (s.upper) place(upper, s.upper.x, s.upper.y, s.upper.tilt)
      else place(upper, s.x, s.y, s.tilt)

      const power = s.result ? 0 : s.power
      glowMaterial.color.copy(glowColor).multiplyScalar(power * 4 + 0.02)
      layout.forEach(([x, z], i) => {
        const k = i < s.engines && power > 0.02 ? 1 : 0.0001
        glows.setMatrixAt(i, at.makeScale(k, k, k).setPosition(x, 0.06, z))
      })
      glows.instanceMatrix.needsUpdate = true

      // Folded back on the way up and for the catch, spread and working during the fall.
      const falling = s.id === 'ship' && s.phase === 'descent'
      for (const { mesh, side, end } of flaps)
        mesh.rotation.y = -side * (Math.PI / 2 - 0.25 + (falling ? 0.05 + Math.max(-0.4, Math.min(0.4, end * s.spin * 2.5)) : s.id === 'ship' ? 0.9 : 0))

      const out = s.upper ? 1 : small ? 0 : 1
      for (const hinge of fins) hinge.rotation.z += (-out * (Math.PI / 2) - hinge.rotation.z) * Math.min(1, dt * 1.5)

      const down = s.upper && s.phase === 'landing' && s.y < 700 ? 1 : 0
      deploy = dt === 0 || s.t === 0 ? down : Math.max(0, Math.min(1, deploy + (down ? dt / 2 : -1)))
      const ease = deploy * deploy * (3 - 2 * deploy)
      for (const { hinge, foot, strut } of legs) {
        const a = ease * LEG.open
        hinge.rotation.z = -a
        foot.rotation.z = THREE.MathUtils.lerp(Math.PI / 2, LEG.open, ease)
        const dx = Math.sin(a) * LEG.strutEnd, dy = Math.cos(a) * LEG.strutEnd - LEG.strutTop
        strut.rotation.z = Math.atan2(-dx, dy)
        const slide = (Math.hypot(dx, dy) - LEG.stage) / (LEG.stages - 1)
        strut.children.forEach((stage, k) => { stage.position.y = k * slide })
      }
    },
  }
}
