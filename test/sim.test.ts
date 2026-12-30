import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { fly, guide, pilot, skipQuiet, startOf } from '../src/guidance.ts'
import { canSeparate, DEORBIT_TOLERANCE, DT, dynamicPressure, legOf, inPlace, LEGS, SATS, step, timeWarp, upperPower, type Input, type Leg, type Part, type State } from '../src/sim.ts'
import { deg, VEHICLES, type VehicleId } from '../src/vehicles.ts'

const vehicles: VehicleId[] = ['falcon', 'starship']
const missions: [VehicleId, Part][] = [['falcon', 'full'], ['starship', 'full'], ['starship', 'return'], ['starship', 'launch']]

describe('the scripted pilot succeeds from every leg', { concurrency: true }, () => {
  for (const [id, part] of missions) for (const from of LEGS[part]) for (const only of [false, true]) for (const assisted of [true, false])
    test(`${id} ${part} from ${from}${only ? ' only' : ''} ${assisted ? 'assisted' : 'manual'}`, () => {
      const s = startOf(id, part, assisted, from, only)
      assert.equal(legOf(s), from)
      const legs = new Set<string>([from])
      let leg = ''
      fly(s, (s) => { leg = legOf(s); if (!only) legs.add(leg); return false })
      assert.ok(s.result?.ok, `${s.result?.title}: ${s.result?.reason}`)
      assert.ok(s.result.score > 50 && s.result.score <= 100, `score ${s.result.score}`)
      if (only) assert.equal(leg, from, 'it ended with the leg')
      else assert.deepEqual([...legs], LEGS[part].slice(LEGS[part].indexOf(from)))
      const labels = s.result.lines.map((l) => l.label) // only what was flown counts
      if (!only) assert.equal(labels.includes('Satellites in orbit'), legs.has('satellites'))
    })
})

for (const assisted of [true, false]) test(`ship return ${assisted ? 'assisted' : 'manual'}`, () => {
  const s = fly(startOf('ship', 'return', assisted))
  assert.ok(s.result?.ok, `${s.result?.title}: ${s.result?.reason}`)
  assert.ok(s.result.score > 50 && s.result.score <= 100, `score ${s.result.score}`)
})

test('ship: turning the belly away from the airflow burns it up, unless assisted', () => {
  const s = startOf('ship', 'return', false)
  for (let i = 0; !s.result && i < 200_000; i++) step(s, { steer: s.tilt < 1.9 ? 1 : 0, throttle: 0, engine: false })
  assert.equal(s.result?.title, 'Burned up')
  const helped = startOf('ship', 'return', true)
  for (let i = 0; !helped.result && i < 200_000; i++) step(helped, { steer: 1, throttle: 0, engine: false })
  assert.notEqual(helped.result?.title, 'Burned up')
})

test('ship: never flipping is a crash', () => {
  const s = startOf('ship', 'return', true)
  for (let i = 0; !s.result && i < 200_000; i++) step(s, { ...pilot(s), engine: false })
  assert.equal(s.result?.title, 'Hit the ground')
})

const idle = { steer: 0, throttle: 0, engine: false }
const run = (s: State, input: (s: State) => typeof idle) => {
  for (let i = 0; !s.result && i < 200_000; i++) step(s, input(s))
  return s
}

for (const id of vehicles) test(`${id}: no landing burn is a crash`, () => {
  const s = run(startOf(id, 'full', true, 'landing'), () => idle)
  assert.equal(s.result?.ok, false)
  assert.equal(s.result.score, 0)
})

test('falcon: skipping the entry burn breaks the booster', () => {
  const s = run(startOf('falcon', 'full', true, 'descent'), (s) => ({ ...pilot(s), engine: false }))
  assert.equal(s.result?.title, 'Broke apart')
})

test('falcon cannot hover: minimum thrust beats its weight when nearly empty', () => {
  const v = VEHICLES.falcon
  assert.ok(v.minThrottle * v.engineThrust > (v.dry + 8_000) * 9.81)
})

test('super heavy can hover: minimum thrust is below its weight', () => {
  const v = VEHICLES.starship
  assert.ok(v.minThrottle * v.engines.final * v.engineThrust < v.dry * 9.81 * 1.05)
})

/** Flies super heavy to the hover near the arms, lets go of the keys, and reports its motion after `seconds`. */
function letGo(assisted: boolean, seconds: number) {
  const v = VEHICLES.starship
  const s = fly(startOf('starship', 'full', assisted, 'landing'), (s) => s.engines === v.engines.final && s.y - v.ref < v.target.y + 60)
  assert.equal(s.result, null)
  s.throttle = 1
  for (let i = 0; i < seconds / DT; i++) step(s, idle)
  return s
}

test('assisted holds the hover for you, manual does not', () => {
  const held = letGo(true, 20)
  assert.equal(held.hovering, true)
  assert.ok(Math.abs(held.vy) < 0.5, `assisted vy ${held.vy}`)
  assert.ok(Math.abs(held.vx) < 0.3, `assisted vx ${held.vx}`)
  assert.ok(Math.abs(held.tilt) < 0.02, `assisted tilt ${held.tilt}`)
  const free = letGo(false, 5)
  assert.equal(free.hovering, false)
  assert.ok(Math.abs(free.vy) > 5, `manual vy ${free.vy}`)
})

/** A good landing one metre above the target, spoiled by `change`. */
function touchdown(id: VehicleId, change: Partial<State>) {
  const v = VEHICLES[id]
  const s = id === 'ship' ? startOf(id, 'return', false) : startOf(id, 'full', false, 'landing')
  Object.assign(s, { phase: 'landing', on: false, power: 0, x: v.target.x, y: v.target.y + v.ref + 1, vx: 0, vy: -1, tilt: 0, spin: 0 }, change)
  return run(s, () => idle).result!
}

for (const id of ['falcon', 'starship', 'ship'] as const) test(`${id}: only a gentle, upright, centred touchdown counts`, () => {
  const { sink, tilt, miss } = VEHICLES[id].limits
  assert.equal(touchdown(id, {}).ok, true)
  assert.match(touchdown(id, { vy: -sink - 4 }).reason, /came down at/)
  assert.match(touchdown(id, { vy: 0, tilt: tilt * 1.5, y: VEHICLES[id].target.y + Math.cos(tilt * 1.5) * VEHICLES[id].ref + 0.2, x: VEHICLES[id].target.x + Math.sin(tilt * 1.5) * VEHICLES[id].ref }).reason, /tilted/)
  assert.equal(touchdown(id, { x: VEHICLES[id].target.x + miss * 2 }).ok, false)
})

test('running dry before touchdown is a crash that says so', () => {
  const s = startOf('falcon', 'full', true, 'landing')
  s.prop = 500
  assert.equal(fly(s).result?.ok, false)
  assert.equal(s.result?.title, 'Out of fuel')
})

/** Flies like a person: five decisions a second, each acted on 0.4 s late, however fast the game runs. */
function flyLate(s: State, warp: (s: State) => number = () => 1, short = false): State {
  const queue: { at: number; input: Input }[] = []
  let input: Input = { steer: 0, throttle: 0, engine: false }
  let next = 0, clock = 0 // real seconds
  for (let i = 0; !s.result && i < 200_000; i++) {
    if (clock >= next) {
      queue.push({ at: clock + 0.4, input: pilot(s) })
      next = clock + 0.2
    }
    while (queue.length && queue[0].at <= clock) {
      input = queue.shift()!.input
      input.engine &&= guide(s).engine !== s.on // the press may be out of date by now
    }
    clock += DT / warp(s)
    step(s, input)
    if (short) skipQuiet(s)
    input.engine = false
  }
  return s
}

for (const [id, part, from] of [['falcon', 'full', 'landing'], ['starship', 'full', 'landing'], ['ship', 'return', 'entry']] as const)
  test(`${id} ${from}: assisted forgives a slow reaction`, () => {
    const s = flyLate(startOf(id, part, true, from))
    assert.ok(s.result?.ok, `${s.result?.title}: ${s.result?.reason}`)
  })

test('thrusters fire toward the commanded turn, and only on the way home', () => {
  const home = startOf('falcon', 'full', false, 'boostback')
  step(home, { steer: 1, throttle: 0, engine: false })
  assert.ok(home.rcs > 0.9)
  step(home, { steer: -1, throttle: 0, engine: false })
  assert.ok(home.rcs < -0.9)
  const up = fly(startOf('falcon', 'full', false), (s) => s.phase === 'ascent')
  step(up, { steer: 1, throttle: 0, engine: false })
  assert.equal(up.rcs, 0)
})

for (const [id, part] of [['falcon', 'crew'], ['starship', 'launch'], ['starship', 'moon']] as const)
  test(`${id} ${part}: the upper stage steers with its engines while they burn, with gas when it coasts, and turns slowly`, () => {
    const s = fly(startOf(id, part, true, 'climb'), (s) => s.power > 0.9)
    for (let t = 0; t < 8; t += DT) {
      step(s, { steer: 1, throttle: 0, engine: false })
      assert.equal(s.rcs, 0)
      assert.ok(Math.abs(s.spin) < 4 * deg, `${s.spin / deg}°/s`)
    }
    s.on = false
    s.power = s.spin = 0
    step(s, { steer: -1, throttle: 0, engine: false })
    assert.ok(s.rcs < -0.9 && s.gimbal === 0)
    s.power = 1
    step(s, { steer: 1, throttle: 0, engine: false })
    assert.ok(Math.abs(s.gimbal) > 0.2 && s.rcs === 0)
  })

for (const id of vehicles)
  test(`${id}: thrusters steer in thin air, grid fins in thick air`, () => {
    const s = fly(startOf(id, 'full', false), (s) => s.phase === 'boostback')
    const east = { steer: 1, throttle: 0, engine: false }
    step(s, east)
    assert.ok(s.rcs > 0.9 && s.fins < 0.05, `thin air: thrusters ${s.rcs}, fins ${s.fins}`)
    fly(s, (s) => s.phase === 'descent' && dynamicPressure(s) > 21_000)
    step(s, east)
    assert.ok(s.rcs === 0 && s.fins > 0.3, `thick air: thrusters ${s.rcs}, fins ${s.fins}`)
    step(s, { ...east, steer: -1 })
    assert.ok(s.fins < -0.3)
  })

for (const [id, part, from] of [['starship', 'full', 'landing'], ['ship', 'return', 'entry']] as const)
  test(`${id} ${from}: autopilot holds a steady throttle over the arms`, () => {
    const s = fly(startOf(id, part, true, from), (s) => s.hovering)
    let presses = 0
    let last = 0
    for (let i = 0; !s.result && i < 200_000; i++) {
      const input = pilot(s)
      if (input.throttle !== last) presses++
      last = input.throttle
      step(s, input)
    }
    assert.ok(s.result?.ok, s.result?.reason)
    assert.ok(presses < 10, `${presses} throttle changes`)
  })

describe('the autopilot lands on the tower in one burn, without hovering', () => {
  for (const [id, part, from] of [['starship', 'full', 'ascent'], ['starship', 'full', 'landing'], ['ship', 'return', 'entry']] as [VehicleId, Part, Leg][])
    for (const assisted of [true, false])
      test(`${id} ${from} ${assisted ? 'assisted' : 'manual'}`, () => {
        const s = startOf(id, part, assisted, from)
        s.auto = true
        let slow = 0
        let input = idle
        for (let i = 0; !s.result && i < 200_000; i++) {
          if (i % 4 === 0) input = pilot(s)
          step(s, input)
          input = { ...input, engine: false }
          if (s.phase === 'landing' && s.on && s.vy > -3 && s.y - VEHICLES[id].ref > VEHICLES[id].target.y + 3) slow += DT
        }
        assert.equal(s.result?.ok, true, s.result?.reason)
        assert.ok(slow < 1, `hung in the air for ${slow.toFixed(1)} s`)
      })
})

const space = { ...idle, engine: true }

for (const id of vehicles) {
  test(`${id}: the engines stop and start again in every phase`, () => {
    for (const phase of ['pad', 'ascent', 'boostback', 'descent', 'landing']) {
      const s = startOf(id, 'full', true)
      if (phase !== 'pad') fly(s, (s) => s.phase === phase && s.t > 20)
      for (let i = 0; i < 6; i++) {
        const was: boolean = s.on
        step(s, space)
        assert.equal(s.phase, phase)
        assert.equal(s.on, !was, `${phase}, press ${i + 1}`)
      }
    }
  })

  test(`${id}: a climb with the engines off for 5 seconds still gets home`, () => {
    const s = fly(startOf(id, 'full', true), (s) => s.phase === 'ascent' && s.y > 5000)
    step(s, space)
    for (let i = 0; i < 5 / DT; i++) step(s, idle)
    assert.equal(s.power, 0)
    assert.equal(guide(s).cue, 'Press Space to restart the engines')
    assert.ok(fly(s).result?.ok, s.result?.reason)
  })

  test(`${id}: one press separates the stages, even with the engines off`, () => {
    const s = fly(startOf(id, 'full', true), canSeparate)
    s.on = false
    assert.ok(pilot(s).engine)
    step(s, space)
    assert.equal(s.phase, 'staging')
  })

  test(`${id}: stopping the engines just after liftoff loses the rocket`, () => {
    const s = fly(startOf(id, 'full', true), (s) => s.phase === 'ascent')
    step(s, space)
    assert.equal(run(s, () => idle).result?.title, 'Lost the rocket')
  })
}

for (const assisted of [true, false]) for (const auto of [true, false])
  test(`deploy ${assisted ? 'assisted' : 'manual'}${auto ? ' auto' : ''}: releases every satellite and gets home`, () => {
    const s = startOf('ship', 'launch', assisted, 'satellites')
    s.auto = auto
    const phases = new Set<string>()
    fly(s, (s) => { phases.add(s.phase); return false })
    assert.ok(s.result?.ok, `${s.result?.title}: ${s.result?.reason}`)
    assert.deepEqual([...phases], ['orbit', 'deploy', 'deorbit', 'descent', 'landing'])
    assert.equal(s.lost, 0)
    assert.equal(s.result.lines.find((l) => l.label === 'Satellites in orbit')?.value, '24 of 24')
  })

test('deploy: the door only opens when the ship is lined up', () => {
  const s = startOf('ship', 'launch', true, 'satellites')
  step(s, space)
  assert.equal(s.phase, 'orbit')
})

test('deploy: satellites leave one at a time and do not push the ship', () => {
  const s = fly(startOf('ship', 'launch', false, 'satellites'), (s) => s.door === 1)
  const { spin } = s
  step(s, space)
  assert.deepEqual([s.sats, s.lost], [SATS - 1, 0])
  assert.ok(Math.abs(s.spin - spin) < 1e-3)
  step(s, idle)
  step(s, space)
  assert.equal(s.sats, SATS - 1, 'the next one needs time to move up')
})

test('deploy: the way the door points decides where a satellite goes', () => {
  const release = (tilt: number, spin = 0) => {
    const s = fly(startOf('ship', 'launch', true, 'satellites'), (s) => s.door === 1)
    Object.assign(s, { tilt: (tilt * Math.PI) / 180, hold: (tilt * Math.PI) / 180, spin })
    step(s, space)
    return [inPlace(s), s.burned, s.gone, s.lost]
  }
  assert.deepEqual(release(0), [1, 0, 0, 0])
  assert.deepEqual(release(20), [1, 0, 0, 0])
  assert.deepEqual(release(-90), [0, 1, 0, 0], 'toward the Earth it burns up')
  assert.deepEqual(release(90), [0, 0, 1, 0], 'toward space it leaves')
  assert.deepEqual(release(-90, 0.2), [0, 0, 0, 1], 'turning too fast, it hits the door')
})

test('deploy: assisted holds the ship where the player aims it', () => {
  const s = fly(startOf('ship', 'launch', true, 'satellites'), (s) => s.door === 1)
  while (s.tilt > -Math.PI / 2) step(s, { ...idle, steer: -1 })
  for (let i = 0; i < 15 / DT; i++) step(s, idle)
  assert.ok(Math.abs(s.tilt + Math.PI / 2) < 0.03 && Math.abs(s.spin) < 0.01, `${s.tilt}`)
  step(s, space)
  assert.equal(s.burned, 1)
  fly(s) // the autopilot turns back upright before it goes on
  assert.equal(s.burned, 1)
  assert.equal(s.result?.lines.find((l) => l.label === 'Satellites in orbit')?.value, `${SATS - 1} of ${SATS}`)
})

test('deploy: a poor burn starts the re-entry off course, too much or too little keeps the ship in orbit', () => {
  const burnt = (miss: number) => {
    const s = fly(startOf('ship', 'launch', true, 'satellites'), (s) => s.phase === 'deorbit')
    s.vx -= 100 - miss / 4000 // what a burn that misses by this much does
    step(s, idle)
    return s
  }
  for (const miss of [-12_000, 12_000]) {
    const s = burnt(miss)
    assert.equal(s.phase, 'descent')
    assert.ok(Math.abs(s.impact - VEHICLES.ship.target.x - miss) < 200, `${s.impact}`)
    assert.ok(fly(s).result?.ok, s.result?.reason)
  }
  for (const miss of [-2 * DEORBIT_TOLERANCE, 2 * DEORBIT_TOLERANCE]) {
    const s = burnt(miss)
    assert.equal(s.phase, 'deorbit')
    assert.ok(fly(s).result?.ok, 'a second burn corrects it')
  }
})

test('deploy: assisted settles on the marker when the player lets go near it', () => {
  for (const release of [30 * deg, 15 * deg, 0]) {
    const s = startOf('ship', 'launch', true, 'satellites')
    while (s.tilt > release) step(s, { steer: -1, throttle: 0, engine: false })
    for (let i = 0; i < 12 / DT; i++) step(s, idle)
    step(s, space)
    assert.equal(s.phase, 'deploy', `let go at ${release / deg}, stopped at ${s.tilt / deg}`)
  }
})

for (const assisted of [true, false])
  test(`launch and deploy ${assisted ? 'assisted' : 'manual'}: liftoff to orbit to tower`, () => {
    const s = startOf('starship', 'launch', assisted)
    const phases = new Set<string>()
    fly(s, (s) => { phases.add(s.phase); return false })
    assert.ok(s.result?.ok, `${s.result?.title}: ${s.result?.reason}`)
    assert.deepEqual([...phases], ['pad', 'ascent', 'staging', 'climb', 'orbit', 'deploy', 'deorbit', 'descent', 'landing'])
    assert.ok(s.orbitError < 1000, `${s.orbitError}`)
    assert.equal(s.lost, 0)
  })

for (const [id, part] of [['falcon', 'crew'], ['starship', 'launch'], ['starship', 'moon']] as const) for (const short of [false, true])
  test(`${short ? 'short ' : ''}${part}: the climb is quick, and one turn to the marker is enough`, () => {
    const s = startOf(id, part, true, 'climb')
    let time = 0
    while (!s.result && s.phase === 'climb') {
      if (short) skipQuiet(s)
      time += DT / timeWarp(s, short)
      const off = guide(s).tilt - s.tilt
      step(s, { ...idle, steer: !s.steered || (s.phaseTime < 20 && Math.abs(off) > 5 * deg) ? Math.sign(off) : 0 })
    }
    assert.ok(!s.result && s.orbitError < 3000, `${s.result?.title} ${s.orbitError}`)
    assert.ok(time < (short ? 25 : 40), `${time} s`)
  })

test('a short flight cuts only when steady on the marker, and hands back control in time', () => {
  for (const assisted of [true, false]) {
    const s = startOf('falcon', 'crew', assisted, 'climb')
    while (s.phase === 'climb' && !s.result) { step(s, idle); assert.equal(skipQuiet(s), 0, 'nobody steered') }
    const t = fly(startOf('falcon', 'crew', assisted, 'climb'), (s) => skipQuiet(s) > 0)
    assert.ok(t.phase === 'climb' && t.on && t.prop > 0 && timeWarp(t, true) === 1)
    let left = 0
    while (t.phase === 'climb' && !t.result) { step(t, pilot(t)); left += DT }
    assert.ok(!t.result && left > 8 && left < 20, `${left} s`)
  }
})

test('launch and deploy: without steering, or with the engines off, the ship misses its orbit', () => {
  for (const engine of [false, true]) {
    const s = fly(startOf('starship', 'launch', true), (s) => s.phase === 'climb')
    step(s, { ...idle, engine })
    for (let i = 0; i < 700 / DT && !s.result; i++) step(s, idle)
    assert.equal(s.result?.title, engine ? 'Fell back' : 'Wrong orbit')
  }
})

for (const id of vehicles) for (const assisted of [true, false])
  test(`${id} ${assisted ? 'assisted' : 'manual'}: the stages part gently, and the booster turns only once clear`, () => {
    const s = fly(startOf(id, 'full', assisted), (s) => s.phase === 'staging')
    const gap = () => s.upper ? (s.upper.x - s.x) * Math.sin(s.tilt) + (s.upper.y - s.y) * Math.cos(s.tilt) : 0 // along the hull: below 0 the booster is inside the upper stage
    let last = 0, lit = -1
    while (s.phase === 'staging') {
      step(s, { steer: -1, throttle: 1, engine: false }) // steering and throttle wait until the stages are apart
      assert.ok(gap() >= last && gap() - last < 20 * DT, 'no jump')
      last = gap()
      if (lit < 0 && upperPower(s) > 0) lit = gap()
      if (s.upper) assert.ok(Math.abs(s.tilt - s.upper.tilt) < 0.03, `${s.tilt - s.upper.tilt}`)
    }
    assert.ok(last > 5, `${last} m apart when the booster turns`)
    while (lit < 0) { step(s, idle); if (upperPower(s) > 0) lit = gap() }
    if (id === 'falcon') assert.ok(lit > 8, `the upper stage lights ${lit} m away`)
    else assert.equal(lit, 0, 'hot staging: the ship lights while attached')
  })

for (const [id, part] of missions)
  test(`short ${id} ${part}: takes less time and still forgives a slow reaction`, () => {
    const seconds = (short: boolean) => {
      const s = startOf(id, part, true)
      let time = 0
      fly(s, (s) => { if (short) skipQuiet(s); time += DT / timeWarp(s, short); return false })
      assert.ok(s.result?.ok, `${s.result?.title}`)
      return time
    }
    assert.ok(seconds(true) < 0.97 * seconds(false), `${seconds(true)} of ${seconds(false)} s`)
    // up to the landing, which is never sped up
    const legs = LEGS[part].slice(0, -1)
    for (const from of legs) {
      const s = flyLate(startOf(id, part, true, from, true), (s) => timeWarp(s, true), true)
      assert.ok(s.result?.ok, `${from}: ${s.result?.title}: ${s.result?.reason}`)
    }
  })
