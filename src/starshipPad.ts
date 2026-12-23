// Super Heavy launch pad: launch mount over a water-cooled plate, and the dressing of the catch tower.
import * as THREE from 'three'
import { at, block, deckTexture, floodlights, hose, railing } from './padParts.ts'
import { beam, black, box, mesh, steel, truss, tube, white } from './sites.ts'
import { TOWER_X } from './vehicles.ts'

const DECK = 0.8
const MOUNT = 19.3 // top of the launch mount; the rocket's base sits at 20 m

/** Steel plate drilled with water holes. */
function plateTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const c = canvas.getContext('2d')!
  c.fillStyle = '#6d6a66'
  c.fillRect(0, 0, 1024, 1024)
  const soot = c.createRadialGradient(512, 512, 40, 512, 512, 512)
  soot.addColorStop(0, 'rgba(28,24,22,.8)')
  soot.addColorStop(1, 'rgba(28,24,22,.15)')
  c.fillStyle = soot
  c.fillRect(0, 0, 1024, 1024)
  c.fillStyle = '#141312'
  for (let ring = 1; ring < 16; ring++) for (let i = 0; i < ring * 7; i++) {
    const a = (i / (ring * 7)) * Math.PI * 2
    c.beginPath()
    c.arc(512 + Math.cos(a) * ring * 31, 512 + Math.sin(a) * ring * 31, 5, 0, 7)
    c.fill()
  }
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** armY is the height of the catch arms. Returns the release control: 0 connected to the rocket, 1 swung away. */
export function buildStarshipPad(group: THREE.Group, armY: number): (back: number) => void {
  const concrete = new THREE.MeshStandardMaterial({
    roughness: 0.95,
    map: deckTexture([[0, 0, 40, 0.8], [16, 14, 22, 0.4], [14, -18, 22, 0.4]], (c) => {
      c.beginPath()
      c.arc(0, 0, 24, 0, 7)
      c.stroke()
      c.strokeRect(TOWER_X - 9, -9, 18, 18)
    }),
  })
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x3f4041, roughness: 0.95 })
  const yellow = new THREE.MeshStandardMaterial({ color: 0xc39a26, roughness: 0.6 })
  const mountSteel = new THREE.MeshStandardMaterial({ color: 0x565b61, roughness: 0.6, metalness: 0.5 })
  const grey = new THREE.MeshStandardMaterial({ color: 0x9da2a5, roughness: 0.65 })

  mesh(group, block(DECK, -56, 56, -48, 48, (p) => {
    if (p.y > 0.5) return
    p.x += Math.sign(p.x) * 2.5
    p.z += Math.sign(p.z) * 2.5
  }), concrete)
  mesh(group, [box(170, 0.3, 136, 6, 0.12, 0), box(330, 0.3, 14, -240, 0.12, -30), box(12, 0.3, 60, 40, 0.12, 96)], asphalt)

  // Water-cooled plate, with the mains that feed it
  mesh(group, tube(10.4, 0.7, 0, DECK + 0.35, 0), [mountSteel, new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.6, metalness: 0.4 }), mountSteel])
  const water: THREE.BufferGeometry[] = []
  for (const x of [-3, 0, 3]) water.push(tube(0.75, 25).rotateX(Math.PI / 2).translate(x, DECK + 0.8, -21.5))
  water.push(tube(1, 46).rotateZ(Math.PI / 2).translate(18, DECK + 1.1, -34.5))
  for (const x of [14, 22, 30, 38]) water.push(tube(2.6, 13, x, DECK + 6.5, -41), new THREE.SphereGeometry(2.6, 24, 10, 0, 7, 0, Math.PI / 2).scale(1, 0.5, 1).translate(x, DECK + 13, -41), tube(0.4, 5, 0, 0, 0).rotateX(Math.PI / 2).translate(x, DECK + 1.2, -37))
  mesh(group, water, grey)

  // Launch mount: six legs carrying a heavy ring
  const legs: THREE.BufferGeometry[] = []
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26, x = Math.cos(a), z = Math.sin(a)
    legs.push(tube(1.45, 15.4, x * 9, DECK + 7.7, z * 9), tube(2.1, 1, x * 9, DECK + 0.5, z * 9, 1.8), tube(1.7, 1.2, x * 9, 15.2, z * 9, 2.1))
    legs.push(beam(at(x * 9, 11, z * 9), at(x * 12.6, 16.6, z * 12.6), 0.7)) // walkway bracket
  }
  const ring = [[5.3, 19], [5.3, 16.2], [6.3, 15.4], [10.6, 15.4], [11.5, 16.4], [11.5, 18.7], [10.9, MOUNT], [5.6, MOUNT], [5.3, 19]]
  mesh(group, legs, mountSteel)
  mesh(group, new THREE.LatheGeometry(ring.map(([r, y]) => new THREE.Vector2(r, y)), 60),
    new THREE.MeshStandardMaterial({ color: 0x565b61, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide }))

  const clamps: THREE.BufferGeometry[] = [], walk: THREE.BufferGeometry[] = [], rail: THREE.BufferGeometry[] = []
  const around = (g: THREE.BufferGeometry, a: number) => g.applyMatrix4(new THREE.Matrix4().makeRotationY(a))
  for (let i = 0; i < 20; i++) clamps.push(around(box(0.9, 1, 0.55, 5.4, MOUNT + 0.4, 0), (i / 20) * Math.PI * 2))
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2
    walk.push(around(box(2.9, 0.18, 2.44, 12.9, 17.6, 0), a))
    rail.push(around(box(0.1, 1.2, 0.1, 14.2, 18.25, 0), a))
  }
  for (const h of [18.3, 18.85]) rail.push(new THREE.TorusGeometry(14.2, 0.05, 6, 72).rotateX(Math.PI / 2).translate(0, h, 0))
  mesh(group, [...clamps, ...[16.9, 17.3].map((y) => new THREE.TorusGeometry(11.7, 0.18, 8, 72).rotateX(Math.PI / 2).translate(0, y, 0))], grey)
  mesh(group, walk, steel)
  mesh(group, rail, yellow)

  // Stair tower, and the hood that fuels the booster through the mount
  mesh(group, truss(1.6, 17.6, 2.93, 0.18), steel, 7.9, DECK, -13.7)
  mesh(group, Array.from({ length: 6 }, (_, i) => box(3, 0.12, 3, 7.9, DECK + 2.9 * (i + 1), -13.7)), steel)
  mesh(group, [box(2.4, 3.4, 3.4, -7.2, MOUNT + 1.7, 0), box(1.2, 1.2, 1.8, -5.6, MOUNT + 2.2, 0)], grey)
  mesh(group, [-1, 0, 1].map((z) => hose(0.3, at(-13.6, 24, z), at(-11.6, 21.6, z), at(-8.3, MOUNT + 1.6, z))), black)

  // Tower: clad base, floors, carriage rails, hoist cables, propellant lines and head frame
  mesh(group, [box(13.6, 9, 13.6, TOWER_X, 4.5, 0)], grey)
  mesh(group, [box(0.2, 4.6, 3.6, TOWER_X + 6.85, 2.9, -3), box(13.7, 0.5, 13.7, TOWER_X, 8.6, 0)], black)
  const floors: THREE.BufferGeometry[] = [], floorRails: THREE.BufferGeometry[] = []
  for (let y = 22; y < 146; y += 22) {
    floors.push(box(12.4, 0.25, 12.4, TOWER_X, y, 0), box(12.4, 0.2, 2, TOWER_X, y, -7.2))
    floorRails.push(...railing(at(TOWER_X - 6, y, -8.1), at(TOWER_X + 6, y, -8.1)))
  }
  floorRails.push(...[[-6, -6, 6, -6], [6, -6, 6, 6], [6, 6, -6, 6], [-6, 6, -6, -6]].flatMap(([x, z, x2, z2]) => railing(at(TOWER_X + x, 146.4, z), at(TOWER_X + x2, 146.4, z2))))
  mesh(group, [
    ...floors, ...[-5.2, 5.2].map((z) => box(0.6, 136, 0.9, TOWER_X + 6.7, 77, z)),
    box(9, 2.6, 5, TOWER_X, 147.8, 0), ...[-3, 3].map((z) => tube(1.5, 0.5).rotateX(Math.PI / 2).translate(TOWER_X + 6.2, 147.6, z)),
    ...[-3.4, -2.6, 2.6, 3.4].map((z) => beam(at(TOWER_X + 7.4, 147, z), at(TOWER_X + 7, armY + 2, z), 0.14)),
  ], steel)
  mesh(group, floorRails, yellow)
  const top = armY + 7
  mesh(group, [-4.4, -3.2, -2].flatMap((x) => [tube(0.42, top - 2, TOWER_X + x, top / 2, 6.9), ...[30, 60, 90].map((y) => box(0.9, 0.3, 1, TOWER_X + x, y, 6.6))]), grey)

  // Catch carriage: ribs, a walkway on top and its hydraulic units
  const ribs: THREE.BufferGeometry[] = []
  for (const z of [-9, 9]) {
    for (let x = -7; x <= 7; x += 3.5) ribs.push(box(0.35, 9, 0.35, TOWER_X + x, armY - 4, z))
    for (const y of [0.3, -8.3]) ribs.push(box(15.4, 0.5, 0.5, TOWER_X, armY + y, z))
    ribs.push(beam(at(TOWER_X - 7, armY - 8, z), at(TOWER_X, armY, z), 0.3), beam(at(TOWER_X, armY, z), at(TOWER_X + 7, armY - 8, z), 0.3))
  }
  mesh(group, ribs, black)
  mesh(group, [-8.7, 8.7].flatMap((z) => railing(at(TOWER_X - 7.3, armY + 0.5, z), at(TOWER_X + 5, armY + 0.5, z))), yellow)
  mesh(group, [box(3, 1.6, 2, TOWER_X - 4, armY + 1.3, 7.4), box(3, 1.6, 2, TOWER_X - 4, armY + 1.3, -7.4)], grey)

  // Quick-disconnect arm: fuels the ship, then swings aside
  const arm = new THREE.Group()
  arm.position.set(TOWER_X + 6.4, top, -4)
  group.add(arm)
  mesh(arm, truss(1.4, 8.6, 2.15, 0.22), steel).rotation.z = -Math.PI / 2
  mesh(arm, [tube(0.6, 5), box(1.4, 4, 3.2, 8.4, 0.2, 0.9)], grey)
  mesh(arm, [-0.6, 0.2, 1].map((z) => hose(0.22, at(-0.5, 1.7, z * 0.6), at(3, 2.1, z), at(6.4, 2.6, z), at(8, 1.6, z))), black)

  // Ground equipment and barriers along the edge
  mesh(group, [box(12, 2.8, 2.6, 46, DECK + 1.4, -20), box(12, 2.8, 2.6, 46, DECK + 1.4, -15), box(5, 3.6, 5, -46, DECK + 1.8, -38), box(8, 3, 3, -34, DECK + 1.5, -40)], grey)
  mesh(group, [box(12.1, 0.3, 2.7, 46, DECK + 0.4, -20), box(12.1, 0.3, 2.7, 46, DECK + 0.4, -15), box(1.6, 0.8, 1.6, 43, DECK + 3.1, -20), box(1.6, 0.8, 1.6, 49, DECK + 3.1, -20), box(2, 2.4, 0.1, -46, DECK + 1.2, -35.45)], black)
  mesh(group, Array.from({ length: 22 }, (_, i) => -52.5 + i * 5).filter((x) => Math.abs(x - 40) > 7).map((x) => box(4.4, 1, 0.6, x, DECK + 0.5, 47)), white)
  floodlights(group, DECK, 32, 60, [[-52, -44], [52, -44], [-52, 8], [53, 8]])

  return (back) => { arm.rotation.y = 1.5 * back * back * (3 - 2 * back) }
}
