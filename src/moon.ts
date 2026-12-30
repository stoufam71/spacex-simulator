// The Moon mission from the tanker on: docking, the burns there, and the landing. There is no air in any of it.
// Near the Moon, x is the way flown over the ground, so its curve shows up as a push upward at high speed.
import type { Guide } from './guidance.ts'
import {
  authority, baseX, baseY, enter, fail, fullThrust, gliding, glideSpeed, handTurn, inSpace, mass, onPad, ORBIT_HEIGHT, ORBIT_PROP, ORBIT_SPEED, points, shareTurn, speed, succeed, tonnes, turnRate,
  LEGS, type Input, type Leg, type ScoreLine, type State,
} from './sim.ts'
import { deg, VEHICLES } from './vehicles.ts'

const MOON = 1_737_400
const MU = 4.9028e12 // the Moon's pull
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const G0 = 9.81

// Refuelling
export const TANKS = 640_000 // one docking stands in for many tanker flights
const PUSH = 0.25 // m/s² from the thrusters
interface Port { reach: number; wide: number; speed: number; lost: number; high: number; away: string; hit: string }
export const TANKER: Port = {
  reach: 10.5, // metres between the middles of the ships once the ports touch
  wide: 1.2, // metres the ports may be apart
  speed: 0.8, // m/s
  lost: 700,
  high: VEHICLES.hls.length,
  away: 'tanker', hit: 'The ship drifted too far away to come back for its fuel.',
}
const STATION: Port = { reach: 2.12, wide: 0.8, speed: 0.4, lost: 400, high: 12, away: 'station', hit: 'Dragon drifted too far away from the space station.' }
/** What the ship is about to dock with. */
export const portOf = (s: State) => (s.id === 'dragon' ? STATION : TANKER)
const FILL = 12 // seconds

// Moon burn. Like the orbit, simplified: only the speed counts.
export const MOON_SPEED = 10_860
const MOON_REACH = 10_000 // metres the path moves at the Moon for each m/s
export const MOON_TOLERANCE = 50_000
export const PASS = 100_000 // height the path should pass the Moon at

// Lunar orbit burn
export const LOW = 15_000 // the low point to brake down to
const LOW_RANGE = [6_000, 30_000]
const HIGH = 500_000 // an orbit reaching higher than this isn't one yet
const ARRIVAL = 2_550 // m/s
const EARLY = 45 // seconds before the closest point

// Landing
export const SMALL_THRUST = 900_000 // all the small engines high on the hull together
const SMALL_THROTTLE = 0.1
const GATE = { x: -900, y: 1500, vx: 90, vy: -110 } // where the braking burn hands over to the landing
const SLOW = { y: 130, vx: 4, vy: -12 } // and where the small engines take over
const BRAKING = 215_000 // metres before the site

/** Metres between the feet and the ground. */
export const above = (s: State) => baseY(s) - VEHICLES.hls.target.y
const gravity = (s: State) => MU / (MOON + s.y) ** 2
/** What pulls the ship down, less what its speed around the Moon takes off. */
const weight = (s: State) => gravity(s) - s.vx ** 2 / (MOON + s.y)
const WAIT = 40 // metres
/** How fast to come down on the small engines, m/s. Waits above the ground until the site is below. */
const sinkRate = (s: State) => {
  const height = above(s)
  return Math.abs(s.x) > 20 ? clamp((height - WAIT) * 0.1, -2, 30) : clamp(height * 0.1, 1.2, 30)
}
/** The small engines carry the ship: no Raptor is lit. */
export const onSmall = (s: State) => s.phase === 'touchdown' && s.engines === 0
const most = (s: State) => (onSmall(s) ? SMALL_THRUST : fullThrust(VEHICLES.hls, s.engines, Infinity))
const least = (s: State) => (onSmall(s) ? SMALL_THROTTLE : VEHICLES.hls.minThrottle)

/** Heights of the lowest and highest points of the orbit. */
export function orbitOf(s: State, vx = s.vx) {
  const r = MOON + s.y
  const turn = r * vx
  const energy = (vx ** 2 + s.vy ** 2) / 2 - MU / r
  const e = Math.sqrt(Math.max(0, 1 + (2 * energy * turn ** 2) / MU ** 2))
  const p = turn ** 2 / MU
  return { low: p / (1 + e) - MOON, high: e < 1 ? p / (1 - e) - MOON : Infinity }
}

/** The orbit is closed, and its low point is where the braking burn can start. */
export function inLowOrbit(s: State) {
  const { low, high } = orbitOf(s)
  return high < HIGH && low > LOW_RANGE[0] && low < LOW_RANGE[1]
}

/** How far the speed is from the one that gives the right low point, m/s. */
function tooFast(s: State): number {
  let lo = 0, hi = 3000
  for (let i = 0; i < 24; i++) {
    const v = (lo + hi) / 2
    if (orbitOf(s, v).low < LOW) lo = v
    else hi = v
  }
  return s.vx - lo
}

/** The ship in Earth orbit, a little way from the tanker. */
export function onDepot(assisted: boolean): State {
  const s = onPad('hls', 'moon', assisted)
  Object.assign(s, { t: 90 * 60, x: 300_000, y: ORBIT_HEIGHT, vx: ORBIT_SPEED })
  meet(s)
  return s
}

export function meet(s: State) {
  Object.assign(s, { on: false, power: 0, vx: ORBIT_SPEED, vy: 0, y: ORBIT_HEIGHT, tilt: 90 * deg, hold: 90 * deg, spin: 0, prop: ORBIT_PROP, engines: 6, docked: 0 })
  s.depot = { x: s.x + 18, y: s.y - 120 }
  enter(s, 'refuel')
}

const cut = (s: State) => !s.on && s.power < 0.05

export function stepMoon(s: State, input: Input, dt: number) {
  const v = VEHICLES.hls
  s.impactAge += dt
  if (s.phase === 'refuel') return refuel(s, input, dt)

  if (input.engine && (s.on || s.prop > 0)) s.on = !s.on
  s.engines =
    s.phase === 'tli' ? (Math.abs(s.vx - MOON_SPEED) < 200 ? 1 : 6) // one engine is enough for the last bit, and easier to stop in time
    : s.phase === 'capture' ? (Math.abs(s.impact) / MOON_REACH < 100 ? 1 : 3)
    : s.phase === 'touchdown' && (s.engines === 0 || speed(s) < 30) ? 0 : 1 // even one Raptor would lift the nearly empty ship off again

  const m = mass(s)
  const max = most(s)
  const height = above(s)
  s.throttle = clamp(s.throttle + input.throttle * 0.55 * dt, least(s), 1)
  s.hovering = s.assisted && s.on && onSmall(s)
  if (s.hovering) {
    const want = input.throttle > 0 ? 3 : input.throttle < 0 ? -clamp(height * 0.17, 1.2, 30) : -sinkRate(s)
    s.throttle = clamp((m * (weight(s) + 1.2 * (want - s.vy))) / (max * Math.cos(s.tilt)), least(s), 1)
  } else if (s.assisted && s.on && (s.phase === 'braking' || s.phase === 'touchdown'))
    s.throttle = clamp(plan(s).throttle + input.throttle * 0.25, least(s), 1)

  s.power += ((s.on ? s.throttle : 0) - s.power) * (1 - Math.exp(-dt / 0.22))
  if (cut(s) && s.power < 0.01) s.power = 0
  s.prop -= (max / (v.isp * v.vacuumGain * G0)) * s.power * dt
  if (s.prop <= 0) Object.assign(s, { prop: 0, on: false, power: 0 })

  const push = (max * s.power) / m
  const ax = Math.sin(s.tilt) * push, ay = Math.cos(s.tilt) * push
  if (s.phase === 'tli') s.vx += ax * dt
  else {
    const swing = (s.vx * s.vy) / (MOON + s.y)
    s.vy += (ay - weight(s)) * dt
    s.vx += (ax - swing) * dt
    s.y += s.vy * dt
  }
  s.x += s.vx * dt

  steer(s, input, dt, height, push)
  s.stress = 0
  progress(s)
}

export function steer(s: State, input: Input, dt: number, height: number, push: number) {
  const most = inSpace(s) ? handTurn(s) : authority(s)
  let turn = most
  if (s.assisted) {
    const rate = inSpace(s) ? turnRate(s) : 0.25
    let want: number
    if (gliding(s)) {
      const lean = clamp(height * 0.3, 2, 20) * deg
      s.hold = clamp((0.3 * (input.steer * glideSpeed(s) - s.vx)) / Math.max(push, 1), -lean, lean)
      want = clamp(1.6 * (s.hold - s.tilt), -0.2, 0.2)
    } else if (input.steer) {
      want = input.steer * rate
      s.hold = s.tilt + (s.spin * Math.abs(s.spin)) / (1.6 * turn)
    } else {
      if (s.phase === 'tli' || s.phase === 'capture' || s.phase === 'retro') { // let go near level, and it settles there
        const level = Math.sign(s.hold) * 90 * deg
        if (Math.abs(s.hold - level) < 30 * deg) s.hold = level
      }
      want = clamp(1.6 * (s.hold - s.tilt), -rate, rate)
      const stop = Math.sqrt(1.6 * turn * Math.abs(s.hold - s.tilt)) // the thrusters are weak: slow down in time
      want = clamp(want, -stop, stop)
    }
    turn = clamp((want - s.spin) * 5, -turn, turn)
  } else turn = input.steer * handTurn(s)
  shareTurn(s, turn / most, s.power > 0.1 && !onSmall(s))
  s.spin += turn * dt
  s.tilt += s.spin * dt
  if (s.tilt > Math.PI) { s.tilt -= 2 * Math.PI; s.hold -= 2 * Math.PI }
  if (s.tilt < -Math.PI) { s.tilt += 2 * Math.PI; s.hold += 2 * Math.PI }
}

/** Starship flies level and sinks onto the tanker below it. Dragon flies forward into the station's port. */
const sinks = (s: State) => s.id === 'hls'

/** Metres left to the port, and how far beside it the ship is: above the station's port, or ahead of the tanker's. */
export const fromDepot = (s: State) => {
  const ahead = s.x - s.depot!.x, over = s.y - s.depot!.y
  return sinks(s) ? { gap: over - portOf(s).reach, off: ahead } : { gap: -ahead - portOf(s).reach, off: over }
}

/** m/s toward the port, and beside it. */
export const closing = (s: State) => (sinks(s) ? { toward: -s.vy, beside: s.vx - ORBIT_SPEED } : { toward: s.vx - ORBIT_SPEED, beside: s.vy })

/** What the steer and throttle keys do toward the port and beside it, and back from that to the keys. */
export const dockKeys = (s: State, a: number, b: number): [number, number] => (sinks(s) ? [-b, a] : [a, b])
export const dockInput = (s: State, toward: number, beside: number) => (sinks(s) ? { steer: beside, throttle: -toward } : { steer: toward, throttle: beside })

function refuel(s: State, input: Input, dt: number) {
  closeIn(s, input, dt)
  if (s.docked > 0) {
    s.prop = Math.min(TANKS, s.prop + (TANKS / FILL) * dt)
    if (s.docked > FILL + 2) {
      if (s.only) return finishMoonLeg(s)
      s.t += 45 * 60
      Object.assign(s, { depot: null, tilt: 60 * deg, hold: 60 * deg, impact: aim(s) })
      enter(s, 'tli')
    }
  }
}

/** Docking. The keys push the ship forward, back, up and down. It keeps its angle by itself. */
export function closeIn(s: State, input: Input, dt: number) {
  const d = s.depot!
  const port = portOf(s)
  const { gap, off } = fromDepot(s) // before either of them moves on
  const touch = () => Object.assign(s, sinks(s) ? { y: d.y + port.reach } : { x: d.x - port.reach })
  d.x += ORBIT_SPEED * dt
  if (s.docked > 0) {
    s.docked += dt
    if (sinks(s)) s.x = d.x
    touch()
    s.pushX = s.pushY = 0
    return
  }
  let { toward: u, beside: w } = closing(s)
  const move = () => {
    const { steer, throttle } = dockInput(s, u, w)
    Object.assign(s, { vx: ORBIT_SPEED + steer, vy: throttle })
  }
  const ease = (rate: number) => clamp(-rate / dt, -PUSH, PUSH) // stops a drift
  const [near, side] = dockKeys(s, input.steer, input.throttle)
  let pushIn = near * PUSH, pushSide = side * PUSH
  if (s.assisted) {
    const top = near > 0 ? clamp(Math.sqrt(0.25 * Math.max(0, gap)), port.speed / 2, 6) : 8 // no faster than it can stop
    const sideTop = clamp(Math.abs(off) * 0.25, 0.3, 3)
    if (!near) pushIn = ease(u)
    else if (u * near > top) pushIn = ease(u - near * top)
    if (!side) pushSide = ease(w)
    else if (w * side > sideTop) pushSide = ease(w - side * sideTop)
  }
  const push = dockInput(s, pushIn, pushSide)
  s.pushX = push.steer
  s.pushY = push.throttle
  u += pushIn * dt
  w += pushSide * dt
  move()
  s.x += s.vx * dt
  s.y += s.vy * dt
  if (Math.hypot(d.x - s.x, s.y - d.y) > port.lost) return fail(s, `Lost the ${port.away}`, port.hit)
  const now = fromDepot(s)
  if (now.gap > 0 || Math.abs(now.off) > port.high || u <= 0) return
  if (Math.hypot(u, w) > port.speed) return fail(s, `Hit the ${port.away}`, `It bumped into the ${port.away} at ${Math.hypot(u, w).toFixed(1)} m/s. The limit is ${port.speed} m/s.`)
  touch()
  if (Math.abs(now.off) > port.wide) {
    u *= -0.6 // the ports missed each other, so it bounces off
    return move()
  }
  Object.assign(s, { docked: dt, dockSpeed: Math.hypot(u, w), vx: ORBIT_SPEED, vy: 0 }, sinks(s) ? { x: d.x } : { y: d.y })
}

const aim = (s: State) => (s.vx - MOON_SPEED) * MOON_REACH

function progress(s: State) {
  if (s.phase === 'tli') {
    s.impact = aim(s)
    if (cut(s) && Math.abs(s.impact) < MOON_TOLERANCE) {
      s.moonMiss = Math.abs(s.impact)
      if (s.only) return finishMoonLeg(s)
      s.t += 3 * 24 * 3600
      const rise = ARRIVAL ** 2 / (MOON + PASS) - MU / (MOON + PASS) ** 2
      Object.assign(s, { x: -ARRIVAL * EARLY, y: PASS + s.impact + (rise * EARLY ** 2) / 2, vx: ARRIVAL, vy: -rise * EARLY, tilt: 0, hold: 0, spin: 0 })
      enter(s, 'capture')
      s.impact = tooFast(s) * MOON_REACH
    } else if (s.prop <= 0) fail(s, 'Never reached the Moon', 'The fuel ran out before the path met the Moon.')
  } else if (s.phase === 'capture') {
    if (s.impactAge > 0.1) {
      s.impact = tooFast(s) * MOON_REACH
      s.impactAge = 0
    }
    if (cut(s) && inLowOrbit(s)) {
      const { low } = orbitOf(s)
      s.lowPoint = low
      if (s.only) return finishMoonLeg(s)
      s.t += 57 * 60 // coasts half way round the Moon, down to the low point
      Object.assign(s, { x: -BRAKING - 15 * 1690, vx: ((MOON + s.y) * s.vx) / (MOON + low), y: low, vy: 0, spin: 0, tilt: -60 * deg, hold: -60 * deg })
      enter(s, 'braking')
      s.throttle = 1
    } else if (s.y > 700_000) fail(s, 'Flew past the Moon', 'It was too fast for the Moon to hold on to. Brake sooner, and for longer.')
    else if (above(s) <= 0) fail(s, 'Hit the Moon', 'It braked too much, and its path met the ground.')
    else if (s.prop <= 0) fail(s, 'Out of fuel', 'The tanks ran dry before it was in a low orbit.')
  } else if (s.phase === 'braking') {
    s.impact = fallTo(s)
    if (above(s) < GATE.y + 300 && speed(s) < 400) {
      if (s.only) return finishMoonLeg(s)
      enter(s, 'touchdown')
    } else if (s.x > 50_000) fail(s, 'Flew past the site', 'It was still too fast when it passed the landing site. Light the engine sooner.')
    else if (above(s) <= 0) fail(s, 'Hit the Moon', `It hit the ground at ${speed(s).toFixed(0)} m/s. There is no air to slow it: only the engine can.`)
    else if (s.vx < -200) fail(s, 'Turned around', 'It burned until it flew back the way it came.')
  } else {
    s.impact = fallTo(s)
    contact(s)
  }
}

/** Where it would come down with the engines off. */
function fallTo(s: State): number {
  const g = Math.max(0.3, weight(s))
  return s.x + (s.vx * (s.vy + Math.sqrt(s.vy ** 2 + 2 * g * Math.max(0, above(s))))) / g
}

function contact(s: State) {
  const { limits } = VEHICLES.hls
  if (s.x < -20_000 || s.x > 20_000) return fail(s, 'Missed the site', 'It flew too far away from the landing site.')
  if (above(s) > 5_000) return fail(s, 'Flew away', 'It climbed back into space.')
  if (above(s) > 0) return
  const miss = Math.abs(baseX(s)), sink = -s.vy, tilt = Math.abs(s.tilt) / deg
  const problem = s.prop <= 0 && sink > limits.sink ? ['Out of fuel', `The tanks ran dry and it came down at ${sink.toFixed(0)} m/s.`]
    : sink > limits.sink ? ['Hard landing', `It came down at ${sink.toFixed(1)} m/s. The limit is ${limits.sink} m/s.`]
    : Math.abs(s.vx) > limits.drift ? ['Tipped over', `It was drifting sideways at ${Math.abs(s.vx).toFixed(1)} m/s. The limit is ${limits.drift} m/s.`]
    : Math.abs(s.tilt) > limits.tilt ? ['Tipped over', `It was tilted ${tilt.toFixed(1)}°. The limit is ${(limits.tilt / deg).toFixed(0)}°.`]
    : miss > limits.miss ? ['Missed the site', `It landed ${miss.toFixed(0)} m from the landing site.`] : null
  if (problem) return fail(s, problem[0], problem[1])
  const flown = (leg: Leg) => LEGS.moon.indexOf(leg) >= LEGS.moon.indexOf(s.from)
  succeed(s, 'On the Moon', 'Starship is standing near the south pole.', [
    { label: 'Vertical speed', value: `${sink.toFixed(1)} m/s`, points: points(sink, 1.3, limits.sink * 1.4) },
    { label: 'Tilt', value: `${tilt.toFixed(1)}°`, points: points(tilt, 0.5, (limits.tilt / deg) * 1.4) },
    { label: 'Distance from the site', value: `${miss.toFixed(1)} m`, points: points(miss, limits.miss * 0.1, limits.miss * 1.3) },
    { label: 'Fuel left', value: tonnes(s.prop), points: points(-s.prop, -20_000, 0) },
    ...(flown('refuel') ? [dockLine(s)] : []),
    ...(flown('tli') ? [moonLine(s)] : []),
    ...(flown('capture') ? [lowLine(s)] : []),
  ])
  Object.assign(s, { on: false, power: 0, vx: 0, vy: 0, spin: 0 })
}

export const dockLine = (s: State): ScoreLine => ({ label: 'Docking speed', value: `${s.dockSpeed.toFixed(2)} m/s`, points: points(s.dockSpeed, portOf(s).speed * 0.5, portOf(s).speed * 1.25) })
const moonLine = (s: State): ScoreLine => ({ label: 'Moon burn', value: `${(s.moonMiss / 1000).toFixed(0)} km off`, points: points(s.moonMiss, 8_000, MOON_TOLERANCE) })
const lowLine = (s: State): ScoreLine => {
  const off = Math.abs(s.lowPoint - LOW)
  return { label: 'Low point of the orbit', value: `${(s.lowPoint / 1000).toFixed(1)} km`, points: points(off, 2_000, LOW_RANGE[1] - LOW) }
}

/** The score of a flight that was one leg only. A landing is scored at touchdown instead. */
function finishMoonLeg(s: State) {
  const fuel: ScoreLine = { label: 'Fuel left', value: tonnes(s.prop), points: 1 }
  if (s.phase === 'refuel') succeed(s, 'Tanks full', 'Starship has the fuel for the Moon.', [dockLine(s)])
  else if (s.phase === 'tli') succeed(s, 'On the way to the Moon', 'It will get there in three days.', [moonLine(s)])
  else if (s.phase === 'capture') succeed(s, 'In lunar orbit', 'The next step is the way down.', [lowLine(s)])
  else {
    const miss = Math.abs(s.x - GATE.x)
    succeed(s, 'Ready to land', 'The landing site is right ahead.', [
      { label: 'Position', value: `${miss.toFixed(0)} m off`, points: points(miss, 300, 4_000) },
      { ...fuel, points: points(-s.prop, -30_000, -5_000) },
    ])
  }
}

/** The thrust that takes the ship through the next gate at the right speed, as an angle and a throttle. */
function plan(s: State) {
  const height = above(s)
  const landing = s.phase === 'touchdown'
  const to = landing ? { x: 0, ...SLOW } : GATE
  const drop = height - to.y
  let left: number, ax: number
  if (landing) {
    left = clamp((2 * drop) / Math.max(5, -s.vy - to.vy), 3, 60)
    ax = (6 * (to.x - s.x)) / left ** 2 - (4 * s.vx + 2 * to.vx) / left
  } else { // steady braking all the way
    left = clamp((2 * (to.x - s.x)) / Math.max(50, s.vx + to.vx), 6, 400)
    ax = to.x > s.x ? (to.vx ** 2 - s.vx ** 2) / (2 * Math.max(200, to.x - s.x)) : -s.vx / 6
  }
  const ay = Math.max(0, (6 * -drop) / left ** 2 - (4 * s.vy + 2 * to.vy) / left + weight(s))
  const full = most(s) / mass(s)
  return { tilt: clamp(Math.atan2(ax, ay), -100 * deg, 100 * deg), throttle: Math.hypot(ax, ay) / full }
}

export function dockCue(s: State): string {
  const { gap, off } = fromDepot(s), port = portOf(s), sink = sinks(s)
  if (Math.abs(off) > port.wide * 0.7 && gap < 60) {
    if (sink) return off < 0 ? 'Hold D to move forward to the ports' : 'Hold A to move back to the ports'
    return off < 0 ? 'Hold W to rise to the port' : 'Hold S to sink to the port'
  }
  return gap > 60 ? (sink ? 'Hold S to sink to the tanker' : `Hold D to move to the ${port.away}`)
    : closing(s).toward > Math.max(port.speed * 0.75, gap * 0.12) ? `Too fast! Hold ${sink ? 'W' : 'A'} to slow down`
    : sink ? 'Touch the tanker gently' : 'Touch the port gently'
}

export function guideMoon(s: State, g: Guide): Guide {
  const press = (engine: boolean, cue: string) => Object.assign(g, { engine, cue, urgent: true })
  if (s.phase === 'refuel') {
    g.tilt = 90 * deg
    g.cue = s.docked === 0 ? dockCue(s) : s.prop < TANKS ? 'Docked. Taking on fuel' : 'Tanks are full'
    return g
  }
  if (s.phase === 'tli' || s.phase === 'capture') {
    const moonward = s.phase === 'tli'
    const over = s.impact / MOON_REACH // m/s
    const side = Math.sign(over) || 1
    const left = Math.abs(over)
    g.tilt = -90 * deg * side
    g.throttle = left < 45 ? VEHICLES.hls.minThrottle : 1
    const lead = ((most(s) * s.power) / mass(s)) * 0.22 // the engine takes a moment to die down
    const good = moonward ? left < MOON_TOLERANCE / MOON_REACH : left < 2 && orbitOf(s).high < HIGH
    if (s.on) {
      if (left < lead + 0.3 || Math.abs(s.tilt - g.tilt) > 90 * deg) press(false, 'Press Space to cut the engine')
      else g.cue = left < 120 ? 'Throttle down, get ready to cut' : moonward ? 'Burn until the path reaches the Moon' : 'Brake until the low point is near 15 km'
    } else if (good) g.cue = moonward ? 'On course for the Moon' : 'In lunar orbit'
    else if (Math.abs(s.tilt - g.tilt) < 10 * deg) press(true, moonward ? 'Press Space for the Moon burn' : 'Press Space to brake')
    else g.cue = side < 0 ? 'Tilt right to the marker' : 'Turn the engines forward'
    return g
  }
  const p = plan(s)
  const height = above(s)
  if (onSmall(s)) {
    const pull = weight(s)
    const want = clamp(-0.12 * s.x, -10, 10)
    const lean = clamp(height * 0.3, 2, 25) * deg
    g.tilt = clamp(Math.atan2(0.6 * (want - s.vx), pull), -lean, lean)
    g.throttle = clamp((mass(s) * (pull + 1.2 * (-sinkRate(s) - s.vy))) / (SMALL_THRUST * Math.cos(s.tilt)), SMALL_THROTTLE, 1)
    if (!s.on) press(true, 'Press Space to restart the engines')
    else g.cue = Math.abs(s.x) < 15 ? (height < 60 ? 'Small engines only. Ease it down' : 'Over the site. Come down slowly')
      : s.x > 0 ? 'Tilt left to the landing site' : 'Tilt right to the landing site'
    return g
  }
  g.tilt = p.tilt
  g.throttle = clamp(p.throttle, VEHICLES.hls.minThrottle, 1)
  if (!s.on) {
    if (s.phase === 'touchdown' || p.throttle > 0.63) press(true, s.phase === 'braking' ? 'Press Space for the braking burn' : 'Press Space to restart the engine')
    else g.cue = 'Turn the engines forward, and get ready to brake'
  } else g.cue = s.phase === 'braking' ? (s.assisted ? 'Follow the marker down' : p.throttle > s.throttle + 0.06 ? 'Throttle up' : p.throttle < s.throttle - 0.06 && s.throttle > 0.4 ? 'Throttle down' : 'Follow the marker down')
    : 'Tip upright with the marker'
  return g
}
