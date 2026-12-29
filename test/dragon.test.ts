import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fly, skipQuiet, startOf } from '../src/guidance.ts'
import { DT, LEGS, onPad, ORBIT_SPEED, step, timeWarp, type Input, type Leg, type State } from '../src/sim.ts'
import { VEHICLES, type VehicleId } from '../src/vehicles.ts'

const idle: Input = { steer: 0, throttle: 0, engine: false }
const space: Input = { ...idle, engine: true }
const start = (from: Leg, assisted = true, only = false, part: 'crew' | 'cargo' = 'crew') => startOf('falcon' as VehicleId, part, assisted, from, only)
/** Holds the same keys until the flight ends, or for `seconds`. */
function hold(s: State, input: Input, seconds = 3000) {
  for (let t = 0; t < seconds && !s.result; t += DT) step(s, { ...input })
  return s
}
const said = (s: State) => `${s.phase} ${s.y.toFixed(0)} m: ${s.result?.title}: ${s.result?.reason}`

for (const part of ['crew', 'cargo'] as const) for (const assisted of [true, false]) for (const auto of [true, false])
  test(`${part} ${assisted ? 'assisted' : 'manual'}${auto ? ' auto' : ''}: liftoff to splashdown`, () => {
    const s = start('ascent', assisted, false, part)
    s.auto = auto
    const phases = new Set<string>()
    fly(s, (s) => { phases.add(s.phase); return false }, 3000)
    assert.ok(s.result?.ok, said(s))
    assert.deepEqual([...phases], ['pad', 'ascent', 'staging', 'climb', 'docking', 'retro', 'reentry', 'splashdown'])
    assert.ok(s.result.score > 80, `score ${s.result.score} ${JSON.stringify(s.result.lines)}`)
  })

for (const leg of LEGS.crew) for (const assisted of [true, false])
  test(`crew ${leg} alone, ${assisted ? 'assisted' : 'manual'}`, () => {
    const s = fly(start(leg, assisted, true), undefined, 3000)
    assert.ok(s.result?.ok, said(s))
    assert.ok(s.result.score > 50, `score ${s.result.score} ${JSON.stringify(s.result.lines)}`)
  })

test('a short flight takes less time', () => {
  const seconds = (short: boolean) => {
    let time = 0
    const s = fly(start('ascent'), (s) => { if (short) skipQuiet(s); time += DT / timeWarp(s, short); return false }, 3000)
    assert.ok(s.result?.ok, said(s))
    return time
  }
  const [short, normal] = [seconds(true), seconds(false)]
  assert.ok(short < 0.9 * normal, `${short} of ${normal} s`)
  assert.ok(normal < 900, `${normal} s`)
})

test('docking: a hard bump is a crash, letting go stops an assisted capsule', () => {
  const s = start('docking', false)
  Object.assign(s, { x: s.depot!.x - 4, y: s.depot!.y, vx: ORBIT_SPEED + 1 })
  assert.equal(hold(s, idle, 10).result?.title, 'Hit the station')
  const a = start('docking')
  a.y = a.depot!.y
  hold(a, { ...idle, steer: 1 }, 200)
  assert.ok(a.result === null && a.phase === 'retro', said(a))
})

test('deorbit: the trunk goes first, and a late stop is corrected by burning back', () => {
  const s = start('retro')
  step(s, { ...space })
  assert.deepEqual([s.trunk, s.on], [false, false])
  fly(s, (s) => s.on)
  hold(s, idle, 40)
  assert.ok(s.result === null && s.on, said(s))
  step(s, { ...space })
  hold(s, idle, 1)
  assert.equal(s.phase, 'retro')
  assert.ok(fly(s, undefined, 3000).result?.ok, said(s))
})

for (const [name, input] of [['no keys', idle], ['right', { ...idle, steer: 1 }], ['left', { ...idle, steer: -1 }]] as const)
  test(`re-entry and splashdown end with a reason when a player only holds: ${name}`, () => {
    for (const leg of ['reentry', 'splashdown'] as const) for (const assisted of [true, false]) {
      const s = hold(start(leg, assisted), input)
      assert.equal(s.result?.ok, false, said(s))
      assert.ok(Number.isFinite(s.x + s.y + s.tilt))
    }
  })

test('re-entry: assisted never burns up, and leaning moves the landing point both ways', () => {
  const at = (steer: number) => hold(start('reentry'), { ...idle, steer }, 130)
  const [west, middle, east] = [at(-1), at(0), at(1)]
  for (const s of [west, middle, east]) assert.equal(s.result, null, said(s))
  assert.ok(west.impact < middle.impact - 15_000 && east.impact > middle.impact + 15_000, `${west.impact} ${middle.impact} ${east.impact}`)
})

test('re-entry: the wrong end forward burns up', () => {
  const s = start('reentry', false)
  s.tilt += Math.PI * 0.6
  assert.equal(hold(s, { ...idle, steer: 1 }).result?.title, 'Burned up')
})

test('parachutes: too fast tears them, a double press is harmless, too late is a hard hit', () => {
  const early = start('splashdown')
  early.vy = -200
  step(early, { ...space })
  assert.equal(early.result?.title, 'Parachutes torn')
  const twice = fly(start('splashdown'), (s) => s.chutes === 1)
  hold(twice, idle, 0.3)
  step(twice, { ...space })
  assert.equal(twice.chutes, 1)
  assert.ok(fly(twice).result?.ok, said(twice))
  const late = fly(start('splashdown'), (s) => s.chutes === 1)
  while (late.y > 90) step(late, idle)
  step(late, { ...space })
  assert.equal(hold(late, idle).result?.title, 'Hit the water')
})

for (const assisted of [true, false])
  test(`escape ${assisted ? 'assisted' : 'manual'}: from the pad to just before separation`, () => {
    for (const failAt of [0.5, 5, 20, 60, 90, 120, 1000]) {
      const s = startOf('falcon', 'escape', assisted)
      s.failAt = failAt
      fly(s, undefined, 3000)
      assert.ok(s.escaped && s.result?.ok, `at ${failAt}: ${said(s)}`)
      assert.ok(s.result.score > 80, `at ${failAt}: ${JSON.stringify(s.result.lines)}`)
    }
  })

test('escape: works before liftoff, by choice, and in a one-phase flight', () => {
  for (const only of [true, false]) {
    const s = start('ascent', true, only)
    step(s, { ...idle, escape: true })
    assert.equal(s.phase, 'escape')
    fly(s, undefined, 3000)
    assert.equal(s.result?.title, 'Crew safe', said(s))
    assert.ok(s.x > 700, `${s.x}`)
  }
})

test('escape: not for Cargo, not for the booster mission, not after separation', () => {
  for (const part of ['cargo', 'full'] as const) {
    const s = onPad('falcon', part, true)
    step(s, { ...idle, escape: true })
    assert.equal(s.id, 'falcon')
  }
  const s = fly(start('ascent'), (s) => s.upper !== null)
  step(s, { ...idle, escape: true })
  assert.equal(s.escaped, false)
})

test('escape: doing nothing after the failure loses the crew', () => {
  const s = fly(startOf('falcon', 'escape', true), (s) => s.broken > 0)
  assert.equal(hold(s, space).result?.title, 'Too late to escape')
})

test('small thrusters: the gas pushes and turns each rocket the way the game moves it', async () => {
  const canvas = { getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) }
  Object.assign(globalThis, { document: { createElement: () => canvas } }) // the models paint their textures while loading
  const { brakeNozzles, drift } = await import('../src/capsule.ts')
  const { turners } = await import('../src/rockets.ts')
  const sum = (places: ReturnType<typeof brakeNozzles>, id: VehicleId = 'dragon') => places.reduce((all, { at, way }) => {
    const x = -way.x, y = -way.y // the push is opposite to the gas
    return { x: all.x + x, y: all.y + y, z: all.z - way.z, turn: all.turn + (at.y - VEHICLES[id].ref) * x - at.x * y } // clockwise is positive
  }, { x: 0, y: 0, z: 0, turn: 0 })
  // Nose to the east: its nose (+y) points east, its side (+x) points down.
  const { east, west, up, down } = drift()
  assert.ok(sum(east).y > 1)
  assert.ok(sum(west).y < -1)
  assert.ok(sum(up).x < -0.5)
  assert.ok(sum(down).x > 0.5)
  for (const id of Object.keys(VEHICLES) as VehicleId[]) {
    const [toEast, toWest] = turners(id).map((places) => sum(places, id))
    assert.ok(toEast.turn > 1 && toWest.turn < -1, `${id} ${toEast.turn} ${toWest.turn}`)
    assert.ok(Math.abs(toEast.z) < 0.1 && Math.abs(toWest.z) < 0.1, id)
  }
  for (const { z } of [east, west, up, down].map((places) => sum(places))) assert.ok(Math.abs(z) < 0.1, `${z}`)
})
