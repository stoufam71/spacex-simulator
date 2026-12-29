import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fly, skipQuiet, startOf } from '../src/guidance.ts'
import { LEG, legPose } from '../src/leg.ts'
import { fromDepot, orbitOf } from '../src/moon.ts'
import { DT, LEGS, step, timeWarp, type Input, type Leg, type State } from '../src/sim.ts'
import { deg, VEHICLES } from '../src/vehicles.ts'

const idle: Input = { steer: 0, throttle: 0, engine: false }
const space: Input = { ...idle, engine: true }
const start = (from: Leg, assisted = true, only = false) => startOf(from === 'ascent' || from === 'climb' ? 'starship' : 'hls', 'moon', assisted, from, only)
/** Holds the same keys until the flight ends, or for `seconds`. */
function hold(s: State, input: Input, seconds = 2000) {
  for (let i = 0; i < seconds / DT && !s.result; i++) step(s, input)
  return s
}

for (const assisted of [true, false]) for (const auto of [true, false])
  test(`moon ${assisted ? 'assisted' : 'manual'}${auto ? ' auto' : ''}: liftoff to touchdown`, () => {
    const s = start('ascent', assisted)
    s.auto = auto
    const phases = new Set<string>()
    fly(s, (s) => { phases.add(s.phase); return false }, 2500)
    assert.ok(s.result?.ok, `${s.phase}: ${s.result?.title}: ${s.result?.reason}`)
    assert.deepEqual([...phases], ['pad', 'ascent', 'staging', 'climb', 'refuel', 'tli', 'capture', 'braking', 'touchdown'])
    assert.ok(s.result.score > 80, `score ${s.result.score}`)
    assert.ok(s.prop > 10_000, `${s.prop} kg left`)
  })

for (const leg of LEGS.moon) for (const assisted of [true, false])
  test(`moon ${leg} alone, ${assisted ? 'assisted' : 'manual'}`, () => {
    const s = fly(start(leg, assisted, true))
    assert.ok(s.result?.ok, `${s.result?.title}: ${s.result?.reason}`)
    assert.ok(s.result.score > 50, `score ${s.result.score}`)
  })

test('moon: a short flight takes less time', () => {
  const seconds = (short: boolean) => {
    let time = 0
    fly(start('ascent'), (s) => { if (short) skipQuiet(s); time += DT / timeWarp(s, short); return false }, 2500)
    return time
  }
  const [short, normal] = [seconds(true), seconds(false)]
  assert.ok(short < 0.75 * normal, `${short} of ${normal} s`)
})

test('refuel: bumping the tanker hard is a crash, off centre pushes the ship back', () => {
  const at = (closing: number, off: number, assisted = false) => {
    const s = start('refuel', assisted)
    Object.assign(s, { x: s.depot!.x + off, y: s.depot!.y + 12, vy: -closing })
    return s
  }
  assert.equal(hold(at(2, 0), idle, 10).result?.title, 'Hit the tanker')
  const s = hold(at(0.5, 4), idle, 10)
  assert.equal(s.result, null)
  assert.equal(s.docked, 0)
  assert.ok(s.vy > 0 && fromDepot(s).gap > 0)
  assert.ok(hold(at(0.5, 0), idle, 10).docked > 0)
})

test('refuel: manual drifts on, assisted stops by itself and never hits the tanker hard', () => {
  assert.equal(hold(start('refuel', false), { ...idle, throttle: 1 }).result?.title, 'Lost the tanker')
  const s = hold(start('refuel'), { ...idle, throttle: -1 }, 10)
  hold(s, idle, 30)
  assert.ok(Math.abs(s.vy) < 0.05)
  s.x = s.depot!.x
  hold(s, { ...idle, throttle: -1 }, 200)
  assert.ok(s.result === null && s.phase === 'tli', `${s.phase} ${s.result?.title}`)
})

for (const leg of ['tli', 'capture'] as const)
  test(`${leg}: a burn that is cut late is corrected by burning back`, () => {
    const s = fly(start(leg, true), (s) => s.on && s.engines === 1)
    for (let i = 0; Math.sign(s.impact) === (leg === 'tli' ? -1 : 1) || Math.abs(s.impact) < 150_000; i++) { step(s, idle); assert.ok(i < 1e5) }
    step(s, space)
    hold(s, idle, 1)
    assert.equal(s.phase, leg)
    assert.ok(fly(s, undefined, 2500).result?.ok, `${s.result?.title}: ${s.result?.reason}`)
  })

test('capture: without braking it flies past, braking too long hits the Moon', () => {
  assert.equal(hold(start('capture'), idle).result?.title, 'Flew past the Moon')
  const s = fly(start('capture'), (s) => s.on)
  assert.match(hold(s, idle).result!.title, /Hit the Moon|Out of fuel/)
})

test('capture: the orbit it leaves is round and low', () => {
  const s = fly(start('capture'), (s) => s.phase === 'braking')
  assert.ok(Math.abs(s.lowPoint - 15_000) < 9_000, `${s.lowPoint}`)
  assert.ok(orbitOf(s).high < 500_000)
})

for (const [name, input] of [['no keys', idle], ['right', { ...idle, steer: 1 }], ['left', { ...idle, steer: -1 }], ['up', { ...idle, throttle: 1 }]] as const)
  test(`braking and landing end with a reason when a player only holds: ${name}`, () => {
    for (const leg of ['braking', 'touchdown'] as const) for (const lit of [true, false]) for (const assisted of [true, false]) {
      const s = start(leg, assisted)
      s.on = lit
      hold(s, input, 4000)
      assert.ok(s.result, `${leg} lit ${lit} assisted ${assisted}: still flying at ${s.y.toFixed(0)} m, ${s.x.toFixed(0)}`)
      assert.ok(Number.isFinite(s.x + s.y + s.tilt))
    }
  })

test('braking: the engine off for 5 seconds still allows a landing', () => {
  for (const assisted of [true, false]) {
    const s = fly(start('braking', assisted), (s) => s.on && s.y < 9000)
    step(s, space)
    hold(s, idle, 5)
    assert.equal(s.on, false)
    assert.ok(fly(s).result?.ok, `${s.result?.title}: ${s.result?.reason}`)
  }
})

test('touchdown: letting go stops the drift and comes down gently, only in assisted', () => {
  const near = (assisted: boolean) => {
    const s = fly(start('touchdown', assisted), (s) => s.engines === 0 && s.on)
    Object.assign(s, { x: 0, vx: 8, vy: 0, tilt: 0, spin: 0, hold: 0, y: VEHICLES.hls.ref + VEHICLES.hls.target.y + 200, throttle: 0.2 })
    return hold(s, idle)
  }
  const s = near(true)
  assert.notEqual(s.result?.title, 'Hard landing')
  assert.notEqual(s.result?.title, 'Tipped over')
  assert.equal(near(false).result?.ok, false)
})

test('touchdown: only a gentle, upright, centred landing counts', () => {
  const land = (change: Partial<State>) => {
    const s = start('touchdown', false)
    Object.assign(s, { x: 0, y: VEHICLES.hls.ref + VEHICLES.hls.target.y + 0.005, vx: 0, vy: -1, tilt: 0, spin: 0, on: false, power: 0, engines: 0, ...change })
    return hold(s, idle, 5).result!
  }
  const { sink, drift, tilt, miss } = VEHICLES.hls.limits
  assert.equal(land({}).ok, true)
  assert.equal(land({ vy: -sink - 1 }).title, 'Hard landing')
  assert.equal(land({ vx: drift + 1 }).title, 'Tipped over')
  assert.equal(land({ tilt: tilt + 2 * deg }).title, 'Tipped over')
  assert.equal(land({ x: miss + 10 }).title, 'Missed the site')
})

test('the lander\'s legs fold with only the strut changing length', () => {
  const folded = legPose(0), rail = LEG.rail
  for (let open = 0; open <= 1.0001; open += 0.02) {
    const { knee, slider, long, pin } = legPose(open)
    assert.ok(slider > 0.58 && slider < 2.8, `the braces reach their rails at ${open}: ${slider}`) // the rails' ends
    assert.ok(Math.abs(Math.hypot(knee.x - rail.x, knee.y - slider, rail.z) - LEG.brace) < 1e-9)
    assert.ok(pin.x > 4.6 && knee.x > 4.6, 'nothing goes into the hull')
    // The strut is two tubes: the folded length has to hold both, and standing they still overlap
    assert.ok(long - LEG.knee < 2 * (folded.long - LEG.knee) - 0.5, `the strut reaches at ${open}: ${long}`)
  }
})
