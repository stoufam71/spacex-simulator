// Falcon 9 launch pad: raised deck, flame trench, launch mount, the strongback that falls back at liftoff, and the crew tower.
import * as THREE from 'three'
import { at, block, deckTexture, floodlights, hose, railing } from './padParts.ts'
import { beam, black, box, mesh, steel, truss, tube, white } from './sites.ts'

const DECK = 3.2 // deck height; the rocket's base sits at 6 m, on the launch mount
const TRENCH = 5 // half width
const REST = 0.03 // strongback lean before launch, radians
const PIVOT = new THREE.Vector3(-5.6, 4.2, 0)

/** Returns the strongback control: 0 holds the rocket, 1 is fully fallen back. */
export function buildFalconPad(group: THREE.Group): (back: number) => void {
  const concrete = new THREE.MeshStandardMaterial({ map: deckTexture([[0, 0, 21, 0.85], [0, 14, 15, 0.6], [0, 27, 15, 0.6]], (c) => c.strokeRect(-15, -13, 30, 26)), roughness: 0.95 })
  const burnt = new THREE.MeshStandardMaterial({ color: 0x2b2725, roughness: 1 })
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x3f4041, roughness: 0.95 })
  const yellow = new THREE.MeshStandardMaterial({ color: 0xc39a26, roughness: 0.6 })
  const frameWhite = new THREE.MeshStandardMaterial({ color: 0xa9adb0, roughness: 0.7 }) // darker than white, or the exhaust light burns it out

  // Deck with sloped banks, split by the trench, and the ramp the rocket is rolled up on
  const slope = (p: THREE.Vector3) => {
    if (p.y > 1) return
    if (Math.abs(p.x) > 40) p.x += Math.sign(p.x) * 5
    if (p.z < -30) p.z -= 5
    if (p.z > 30) p.z += 3
  }
  mesh(group, [
    block(DECK, -46, -TRENCH, -32, 34, slope), block(DECK, TRENCH, 46, -32, 34, slope), block(DECK, -TRENCH, TRENCH, -32, -8, slope),
    block(DECK, -112, -45.9, -6, 6, (p) => { if (p.x < -100 && p.y > 1) p.y = 0.35 }),
  ], concrete)
  mesh(group, [box(136, 0.3, 104, 0, 0.12, 0), box(72, 0.3, 14, -146, 0.12, 0), box(9, 0.3, 48, 34, 0.12, 74)], asphalt)

  // Flame trench: scorched lining, and a wedge under the engines that turns the exhaust out toward +z
  const wedge = new THREE.BoxGeometry(TRENCH * 2, 0.6, 14.5).rotateX(0.215).translate(0, 1.75, -1)
  mesh(group, [
    box(TRENCH * 2, 0.2, 46, 0, 0.32, 15), wedge,
    ...[-1, 1].map((s) => box(0.3, DECK - 0.1, 42, s * (TRENCH - 0.1), DECK / 2, 13)),
  ], burnt)
  mesh(group, [-1, 1].map((s) => box(0.9, 0.35, 42, s * (TRENCH + 0.35), DECK + 0.1, 13)), steel)

  // Launch mount: a frame across the trench with four hold-down clamps between the folded legs
  const frame: THREE.BufferGeometry[] = []
  for (const s of [-1, 1]) {
    frame.push(box(15, 1.3, 1.3, 0, 4.5, s * 3.3), box(1.3, 1.3, 7.9, s * 3.3, 4.5, 0), box(0.8, 0.9, 7.9, s * 6.9, 4.5, 0))
    for (const z of [-3.3, 3.3]) frame.push(box(2, 1.2, 2, s * 6.7, 3.6, z), beam(at(s * 6.5, 4, z), at(s * 3.3, 4, -z), 0.35))
  }
  mesh(group, frame, steel)
  const clamps: THREE.BufferGeometry[] = []
  for (let i = 0; i < 4; i++) {
    const turn = new THREE.Matrix4().makeRotationY((i * Math.PI) / 2)
    clamps.push(...[beam(at(3.3, 5, 0), at(2.45, 7.3, 0), 0.6), beam(at(3.3, 5, 0), at(3.5, 6.6, 0), 0.35), box(0.7, 0.5, 0.9, 2.2, 7.2, 0)].map((g) => g.applyMatrix4(turn)))
  }
  mesh(group, clamps, white)

  // Strongback on its carriage
  const strongback = new THREE.Group()
  strongback.position.copy(PIVOT)
  group.add(strongback)
  mesh(strongback, truss(1.75, 56, 4, 0.24), frameWhite)
  const arms: THREE.BufferGeometry[] = [], pads: THREE.BufferGeometry[] = []
  for (const y of [31, 50]) {
    const reach = 5.6 + y * REST // the rocket's axis, seen from the leaning strongback
    arms.push(box(reach - 4, 1, 3.4, (reach - 4) / 2 + 1.7, y, 0), box(0.8, 1, 5.6, reach - 2.4, y, 0))
    for (const s of [-1, 1]) {
      arms.push(box(3, 0.8, 0.5, reach - 1.1, y, s * 2.55), beam(at(1.7, y - 4, s * 1.7), at(reach - 2.4, y - 0.4, s * 2.4), 0.25))
      pads.push(box(1.6, 1.1, 0.4, reach - 0.4, y, s * 2.1))
    }
  }
  for (let y = 8; y < 56; y += 8) pads.push(box(3.7, 0.12, 3.7, 0, y, 0)) // work platforms
  const skin = (y: number, r = 1.8) => 5.6 + y * REST - r
  mesh(strongback, arms, frameWhite)
  mesh(strongback, [
    ...pads,
    ...[-0.7, 0, 0.7].map((z) => tube(0.2, 54, 1.2, 27, z)), // propellant and power lines
    hose(0.16, at(1.4, 51, 0.7), at(2.8, 48.2, 0.9), at(skin(48.6), 48.6, 0.6)),
    hose(0.16, at(1.4, 55, -0.7), at(2.8, 52.4, -0.9), at(skin(53.5), 53.5, -0.6)),
  ], black)
  mesh(strongback, hose(0.42, at(0.6, 55, 0), at(1.4, 58.6, 0), at(3.2, 59.2, 0), at(skin(61.5, 2.5), 61.5, 0)), white) // fairing air duct
  mesh(group, [box(15, 1.1, 4.6, -13, 4.5, 0), box(2.4, 2.4, 0.7, -5.8, 4.6, 2.4), box(2.4, 2.4, 0.7, -5.8, 4.6, -2.4),
    ...[-19, -16, -11, -8].flatMap((x) => [-1.9, 1.9].map((z) => tube(0.55, 0.5).rotateX(Math.PI / 2).translate(x, 3.95, z)))], black)

  // Rails up the ramp and across the deck
  mesh(group, [-1.9, 1.9].flatMap((z) => [box(38, 0.22, 0.28, -27, DECK + 0.1, z), beam(at(-46, DECK + 0.1, z), at(-112, 0.45, z), 0.26), box(70, 0.22, 0.28, -147, 0.36, z)]), steel)

  // Water system: mains along the back, and a ring of nozzles around the mount
  mesh(group, [
    tube(0.55, 36).rotateZ(Math.PI / 2).translate(28, 4.1, -10.5), tube(0.4, 36).rotateZ(Math.PI / 2).translate(28, 4, -12.2),
    ...[12, 20, 28, 36, 44].map((x) => box(0.5, 0.9, 3.2, x, DECK + 0.3, -11.3)),
    ...[[-9.5, -7], [9.5, -7], [-9.5, 7], [9.5, 7]].flatMap(([x, z]) => [tube(0.45, 2.2, x, DECK + 1.1, z), tube(0.5, 0.7, x, DECK + 2.5, z, 1.1)]),
  ], white)

  // Pad equipment
  mesh(group, [box(9, 3, 3, 27, DECK + 1.5, -22), box(6, 2.6, 3, 37, DECK + 1.3, -22), box(5, 3.4, 5, -30, DECK + 1.7, -22), box(3, 2, 2, -22, DECK + 1, -22)], white)
  mesh(group, [box(9.1, 0.3, 3.1, 27, DECK + 0.5, -22), box(1.6, 0.8, 1.6, 25, DECK + 3.4, -22), box(1.6, 0.8, 1.6, 29, DECK + 3.4, -22), box(2, 2.4, 0.1, -30, DECK + 1.2, -19.45)], black)

  mesh(group, [
    ...[-1, 1].flatMap((s) => [
      ...railing(at(s * (TRENCH + 1.2), DECK, 8), at(s * (TRENCH + 1.2), DECK, 33.5)),
      ...railing(at(s * (TRENCH + 1.2), DECK, 33.5), at(s * 45.5, DECK, 33.5)),
      ...railing(at(s * 45.5, DECK, 7), at(s * 45.5, DECK, 33.5)),
      ...railing(at(s * 45.5, DECK, -31.5), at(s * 45.5, DECK, -7)),
    ]),
    ...railing(at(-45.5, DECK, -31.5), at(45.5, DECK, -31.5)),
  ], yellow)

  crewTower(group)
  floodlights(group, DECK, 24, 30, [[-41, -28], [41, -28], [-44, 4], [44, 4]])

  return (back) => { strongback.rotation.z = REST + 0.6 * back * back * (3 - 2 * back) }
}

/** The crew tower at pad 40, where every crew launches from since 2026. Measured on NASA's photos of Crew-13.
 * The arm is swung clear of the rocket, as it is from long before liftoff. */
function crewTower(group: THREE.Group) {
  const tower = new THREE.Group()
  tower.position.set(0, DECK, -27) // at a right angle to the strongback
  group.add(tower)
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.65, metalness: 0.4 })
  const pale = new THREE.MeshStandardMaterial({ color: 0xb9bdbf, roughness: 0.7 })
  const X = 5.8, Z = 5.6, BAY = 6.4, BAYS = 12, TOP = BAY * BAYS, OUT = X + 8 // OUT: how far the platforms at the top stick out

  const frame: THREE.BufferGeometry[] = [box(3.9, TOP + 3.4, 4.4, -1.6, TOP / 2 + 1.7, 1)] // the elevator's shaft, up through the roof
  const corners = [[-X, Z], [X, Z], [X, -Z], [-X, -Z]]
  corners.forEach(([x, z], i) => {
    const [nx, nz] = corners[(i + 1) % 4]
    frame.push(box(0.7, TOP, 0.7, x, TOP / 2, z))
    for (let k = 0; k < BAYS; k++) {
      const y = k * BAY, [from, to] = k % 2 ? [y, y + BAY] : [y + BAY, y]
      frame.push(beam(at(x, y + BAY, z), at(nx, y + BAY, nz), 0.75), beam(at(x, from, z), at(nx, to, nz), 0.42))
    }
  })
  for (let k = 0; k < BAYS; k++) { // stairs: two flights a floor, with a landing between them
    const y = k * BAY
    frame.push(box(4.6, 0.15, 2, 3.2, y + BAY, 4.4), box(4.6, 0.15, 2, 3.2, y + BAY / 2, -4.4))
    for (const [x, y0, y1] of [[2.2, y, y + BAY / 2], [4.4, y + BAY, y + BAY / 2]]) for (const side of [-0.8, 0.8]) frame.push(beam(at(x + side, y0, 3.5), at(x + side, y1, -3.5), 0.22), beam(at(x + side, y0 + 1.1, 3.5), at(x + side, y1 + 1.1, -3.5), 0.08))
  }

  // Four platforms at the top with the machinery, and the slides for getting away under the second one from the bottom
  const rails: THREE.BufferGeometry[] = [...railing(at(-X, TOP, Z), at(OUT, TOP, Z)), ...railing(at(-X, TOP, -Z), at(OUT, TOP, -Z)), ...railing(at(OUT, TOP, -Z), at(OUT, TOP, Z)), ...railing(at(-X, TOP, -Z), at(-X, TOP, Z))]
  for (let k = 0; k < 4; k++) {
    const y = TOP - k * BAY
    frame.push(box(OUT - X, 0.3, Z * 2, (OUT + X) / 2, y, 0), box(0.6, 0.9, Z * 2, OUT, y, 0), ...[-Z, Z].map((z) => box(OUT - X, 0.9, 0.6, (OUT + X) / 2, y, z)))
    if (!k) continue
    rails.push(...railing(at(X, y, Z), at(OUT, y, Z)), ...railing(at(OUT, y, -Z), at(OUT, y, Z)))
    frame.push(...[-Z, Z].map((z) => beam(at(OUT, y, z), at(X, y + BAY, z), 0.4)))
    if (k !== 2) frame.push(box(3.4, 2, 3, X + 3, y + 1.4, 1.2), box(1.8, 1.4, 5, X + 6, y + 1.1, -1), tube(0.35, 5.5, 0, 0, 0).rotateX(Math.PI / 2).translate(X + 3, y + 3, 0), tube(0.6, 2.4, X + 5.8, y + 1.5, 3.4))
  }
  frame.push(...[-Z, Z].map((z) => box(0.5, 3 * BAY, 0.5, OUT, TOP - 1.5 * BAY, z)))
  frame.push(...[2.2, 5.4].map((x) => new THREE.BoxGeometry(2, 3.4, 2.4).rotateZ(0.7).translate(X + x, TOP - 2 * BAY - 1.6, 1)))
  frame.push(...[-3, -1.4, 0].map((x) => tube(0.05, 4, x, TOP + 5, 0)))
  mesh(tower, frame, dark)
  mesh(tower, rails, dark)
  mesh(tower, [[-X - 0.5, Z], [X - 0.6, Z + 0.55], [-X - 0.5, -Z], [X + 0.5, -Z]].map(([x, z]) => box(0.6, TOP, 0.6, x, TOP / 2, z)), pale)

  // The arm: a closed walkway with a band of windows, on big triangular brackets
  const arm = new THREE.Group()
  arm.position.set(-X - 0.4, 69.2 - DECK, Z) // level with the hatch
  arm.rotation.y = Math.PI - 0.1 // it swings a quarter turn from the capsule's hatch
  tower.add(arm)
  const LONG = 26, WIDE = 2.9
  const side = new THREE.Shape([[0, 4.9], [1.2, 4.9], [8.4, 1.75], [8.4, -1.55], [1.2, -4.7], [0, -4.7]].map(([x, y]) => new THREE.Vector2(x, y)))
  for (const k of [-1, 1]) side.holes.push(...[[[0.9, 2.3], [0.9, 4], [3, 3.2], [3, 2.3]], [[3.7, 2.3], [3.7, 2.9], [5.1, 2.3]]].map((hole) => new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y * k)))))
  mesh(arm, [
    box(LONG, 1.1, WIDE, LONG / 2, 1.2, 0), box(LONG, 1.2, WIDE, LONG / 2, -0.95, 0), box(0.35, 3.3, WIDE, LONG - 0.17, 0.1, 0),
  ], white)
  mesh(arm, [-1, 1].map((k) => new THREE.ExtrudeGeometry(side, { depth: 0.3, bevelEnabled: false }).translate(0, 0, k * 1.45 - 0.15)), white)
  mesh(arm, [box(LONG - 0.3, 1, WIDE - 0.1, LONG / 2 - 0.1, 0.15, 0), box(8.2, 1, 3.24, 4.6, 0.15, 0), box(1.2, 10.5, 1.2, -0.4, 0.1, 0)], black)
  mesh(arm, Array.from({ length: 9 }, (_, i) => box(2.3, 0.66, i < 3 ? 3.28 : WIDE - 0.04, 1.95 + i * 2.75, 0.15, 0)), new THREE.MeshStandardMaterial({ color: 0x6f7f86, roughness: 0.15, metalness: 0.5 }))
}
