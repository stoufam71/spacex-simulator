// Pieces shared by both launch pads.
import * as THREE from 'three'
import { beam, black, box, mesh, steel, tube } from './sites.ts'

export const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
export const hose = (r: number, ...points: THREE.Vector3[]) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, r, 8)

/** Concrete, painted in metres with the rocket at the origin. soot: [x, z, radius, strength]. */
export function deckTexture(soot: number[][], markings: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 2048
  const c = canvas.getContext('2d')!
  c.scale(2048 / 120, 2048 / 120)
  c.translate(60, 60)
  c.fillStyle = '#8b8880'
  c.fillRect(-60, -60, 120, 120)
  const spot = () => Math.random() * 120 - 60
  // Each poured panel has its own tone, with dark joints between them
  for (let x = -60; x < 60; x += 6) for (let z = -60; z < 60; z += 6) {
    const g = 118 + Math.random() * 34
    c.fillStyle = `rgba(${g},${g - 3},${g - 10},.55)`
    c.fillRect(x, z, 6, 6)
  }
  for (let i = 0; i < 9000; i++) {
    const g = 85 + Math.random() * 75
    c.fillStyle = `rgba(${g},${g},${g - 6},.16)`
    c.fillRect(spot(), spot(), 0.1 + Math.random() * 0.9, 0.1 + Math.random() * 0.6)
  }
  for (let i = 0; i < 70; i++) {
    const x = spot(), z = spot(), r = 1 + Math.random() * 4
    const stain = c.createRadialGradient(x, z, 0, x, z, r)
    stain.addColorStop(0, 'rgba(48,44,38,.24)')
    stain.addColorStop(1, 'rgba(48,44,38,0)')
    c.fillStyle = stain
    c.fillRect(x - r, z - r, r * 2, r * 2)
  }
  c.fillStyle = 'rgba(38,36,33,.75)'
  for (let k = -60; k <= 60; k += 6) { c.fillRect(k - 0.05, -60, 0.1, 120); c.fillRect(-60, k - 0.05, 120, 0.1) }
  for (const [x, z, r, a] of soot) {
    const burn = c.createRadialGradient(x, z, 2, x, z, r)
    burn.addColorStop(0, `rgba(24,21,19,${a})`)
    burn.addColorStop(1, 'rgba(24,21,19,0)')
    c.fillStyle = burn
    c.fillRect(x - r, z - r, r * 2, r * 2)
  }
  c.lineWidth = 0.45
  c.strokeStyle = '#c99a2e' // keep-out lines
  markings(c)
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

/** A block standing on the ground. `move` shifts its corners, to slope a side; the texture follows world position. */
export function block(height: number, x0: number, x1: number, z0: number, z1: number, move: (p: THREE.Vector3) => void) {
  const g = box(x1 - x0, height, z1 - z0, (x0 + x1) / 2, height / 2, (z0 + z1) / 2)
  const pos = g.attributes.position, uv = g.attributes.uv, p = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i)
    move(p)
    pos.setXYZ(i, p.x, p.y, p.z)
    uv.setXY(i, (p.x + 60) / 120, 1 - (p.z + 60) / 120)
  }
  g.computeVertexNormals()
  return g
}

export function railing(a: THREE.Vector3, b: THREE.Vector3) {
  const n = Math.round(a.distanceTo(b) / 2.6)
  const up = (p: THREE.Vector3, h: number) => p.clone().setY(p.y + h)
  const parts = [0.6, 1.15].map((h) => beam(up(a, h), up(b, h), 0.09))
  for (let i = 0; i <= n; i++) {
    const p = a.clone().lerp(b, i / n)
    parts.push(box(0.11, 1.2, 0.11, p.x, p.y + 0.6, p.z))
  }
  return parts
}

/** Light masts standing on the deck, aimed at the rocket. */
export function floodlights(group: THREE.Group, deck: number, height: number, aim: number, spots: number[][]) {
  const lampFace = new THREE.MeshBasicMaterial({ color: 0xfff6e0 })
  for (const [x, z] of spots) {
    mesh(group, [tube(0.35, height, x, deck + height / 2, z, 0.2), box(1.6, 0.3, 1.6, x, deck + 0.15, z)], steel)
    const head = new THREE.Group()
    head.position.set(x, deck + height, z)
    head.lookAt(0, aim, 0)
    group.add(head)
    mesh(head, [box(4.2, 2.4, 0.3)], black)
    mesh(head, [-1.4, 0, 1.4].flatMap((u) => [-0.6, 0.6].map((w) => box(1, 0.85, 0.1, u, w, 0.2))), lampFace)
  }
}
