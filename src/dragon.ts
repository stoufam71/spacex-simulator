// Dragon on its own: docking, the way home, the parachutes, and the escape from a failing rocket.
import type { Guide } from './guidance.ts'
import { closeIn, dockCue, dockLine, steer } from './moon.ts'
import {
  airDensity, authority, baseX, baseY, burnLine, DEORBIT_REACH, DEORBIT_TOLERANCE, dynamicPressure, EARTH, enter, fail, fullThrust, gravity, LEGS, mass, ORBIT_SPEED, orbitLine,
  points, speed, succeed, upperBase, type Input, type Leg, type ScoreLine, type State,
} from './sim.ts'
import { COAST_X, deg, VEHICLES } from './vehicles.ts'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const G0 = 9.81
const v = VEHICLES.dragon

export const ON_TOP = 16.1 // height of the heat shield above the upper stage's engine exit
const STATION_HEIGHT = 420_000
const BRAKE = 100 // m/s the deorbit burn takes off
const LEAN = 20 * deg // how far an assisted capsule leans to steer
const ESCAPE_THRUST = 568_000 // eight engines
const ESCAPE_BURN = 5.5 // seconds
const TRUNK_DROP = 9_000 // below this height the parachutes come next

const DROGUES = { height: 5_500, fastest: 170, area: 55, open: 2 } // open: seconds to fill
const MAINS = { height: 1_800, fastest: 90, area: 3_000, open: 7 }
const STRETCH = 3 // seconds the small parachutes need before the main ones can follow

/** The tilt that points the heat shield into the airflow. */
export const shieldFirst = (s: State) => Math.atan2(-s.vx, -s.vy)

/** The escape works from the pad until the stages part. Cargo Dragon has no escape engines. */
export const crewed = (s: State) => s.part === 'crew' || s.part === 'escape'
export const canEscape = (s: State) => s.id === 'falcon' && crewed(s) && !s.upper && !s.result

/** In orbit, a little way behind the space station and below it. */
export function approach(s: State) {
  Object.assign(s, {
    id: 'dragon', on: false, power: 0, throttle: 1, engines: 4, prop: v.prop, trunk: true, door: 0, docked: 0,
    t: s.t + 20 * 3600, y: STATION_HEIGHT, vx: ORBIT_SPEED, vy: 0, tilt: 90 * deg, hold: 90 * deg, spin: 0, rcs: 0,
  })
  s.depot = { x: s.x + 120, y: s.y + 9 }
  enter(s, 'docking')
}

const splashAt = (vx: number) => v.target.x + (vx - ORBIT_SPEED + BRAKE) * DEORBIT_REACH

/** Clear of the station, months later. */
function leave(s: State) {
  s.t += (s.part === 'cargo' ? 30 : 180) * 86_400
  Object.assign(s, { depot: null, docked: 0, y: STATION_HEIGHT, vx: ORBIT_SPEED, vy: 0, tilt: 40 * deg, hold: 40 * deg, spin: 0, impact: splashAt(ORBIT_SPEED) })
  enter(s, 'retro')
}

/** Falls into the air half an orbit later, `miss` metres off course. */
function meetAir(s: State, miss: number) {
  s.t += 40 * 60
  Object.assign(s, { x: 0, y: 88_000, vx: 5_000, vy: -430, spin: 0, on: false, power: 0 })
  s.tilt = s.hold = shieldFirst(s)
  s.x = v.target.x - splashPoint(s) + miss
  s.impact = splashPoint(s)
  enter(s, 'reentry')
}

export function escape(s: State) {
  const from = VEHICLES.falcon
  const along = upperBase('falcon') + ON_TOP + v.ref - from.ref
  Object.assign(s, {
    id: 'dragon', escaped: true, reaction: s.broken, trunk: true, x: s.x + Math.sin(s.tilt) * along, y: s.y + Math.cos(s.tilt) * along,
    prop: v.prop, engines: 4, on: true, throttle: 1, power: 1, door: 0, hold: s.tilt,
  })
  enter(s, 'escape')
}

export function stepDragon(s: State, input: Input, dt: number) {
  s.door = clamp(s.door + (s.phase === 'docking' ? dt : s.phase === 'reentry' ? -dt : 0) / 5, 0, 1) // the nose cap covers the port and the thrusters used to brake
  if (s.phase === 'docking') {
    closeIn(s, input, dt)
    if (s.docked > 6) {
      if (s.only) succeed(s, 'Docked', s.part === 'cargo' ? 'The supplies have arrived at the space station.' : 'The crew has arrived at the space station.', [dockLine(s)])
      else leave(s)
    }
  } else if (s.phase === 'retro') brake(s, input, dt)
  else fly(s, input, dt)
}

/** The deorbit burn. The thrusters used sit under the nose cap, so the nose points forward to brake. */
function brake(s: State, input: Input, dt: number) {
  if (input.engine) {
    if (s.trunk) s.trunk = false
    else if (s.on || s.prop > 0) s.on = !s.on
  }
  const thrust = fullThrust(v, s.engines, s.y)
  s.throttle = clamp(s.throttle + input.throttle * 0.55 * dt, v.minThrottle, 1)
  s.power += ((s.on ? s.throttle : 0) - s.power) * (1 - Math.exp(-dt / 0.22))
  if (!s.on && s.power < 0.01) s.power = 0
  s.prop = Math.max(0, s.prop - (thrust / (v.isp * G0)) * s.power * dt)
  if (s.prop <= 0) Object.assign(s, { on: false, power: 0 })
  s.vx -= ((Math.sin(s.tilt) * thrust * s.power) / mass(s)) * dt
  s.x += s.vx * dt
  steer(s, input, dt, Infinity, 0)
  s.stress = 0
  s.impact = splashAt(s.vx)
  const miss = s.impact - v.target.x
  if (!s.on && s.power < 0.05 && Math.abs(miss) < DEORBIT_TOLERANCE) {
    s.power = 0
    s.burnMiss = Math.abs(miss)
    if (s.only) return succeed(s, 'On the way home', 'Dragon will meet the air half an orbit from here.', [burnLine(s)])
    meetAir(s, miss)
  } else if (s.prop <= 0) fail(s, 'Stuck in orbit', 'The fuel ran out before Dragon was on its way down.')
}

/** Drag area of the open parachutes, m². */
const cloth = (s: State) => {
  const c = s.chutes === 2 ? MAINS : DROGUES
  return s.chutes ? c.area * clamp(s.chuteAge / c.open, 0.05, 1) ** 2 : 0
}
/** What is left of gravity at speed around the Earth. */
const pull = (y: number, vx: number) => gravity(y) - vx ** 2 / (EARTH + y)

function fly(s: State, input: Input, dt: number) {
  const m = mass(s)
  if (s.phase === 'escape') {
    s.on = s.phaseTime < ESCAPE_BURN
    s.power += ((s.on ? 1 : 0) - s.power) * (1 - Math.exp(-dt / 0.15))
    if (!s.on && s.power < 0.01) s.power = 0
    s.prop = Math.max(0, s.prop - (v.prop / ESCAPE_BURN) * s.power * dt)
  }
  s.chuteAge += dt
  if (input.engine && s.phase === 'splashdown') {
    const next = s.chutes === 0 ? DROGUES : MAINS
    if (s.chutes === 0 || (s.chutes === 1 && s.chuteAge > STRETCH)) {
      if (speed(s) > next.fastest) return fail(s, 'Parachutes torn', `They opened at ${(speed(s) * 3.6).toFixed(0)} km/h. The limit is ${(next.fastest * 3.6).toFixed(0)} km/h.`)
      if (s.chutes === 0) s.drogueAt = baseY(s)
      else s.mainsAt = baseY(s)
      s.chutes++
      s.chuteAge = 0
    }
  }

  // Forces
  const nx = Math.sin(s.tilt), ny = Math.cos(s.tilt)
  const sp = speed(s)
  const rhoV = 0.5 * airDensity(s.y) * sp
  const along = s.vx * nx + s.vy * ny
  const drag = rhoV * along * (along > 0 ? v.dragUp : v.dragDown), side = rhoV * v.lift, slow = rhoV * cloth(s)
  const push = ESCAPE_THRUST * (s.phase === 'escape' ? s.power : 0) - drag
  s.vx += ((push * nx - side * (s.vx - along * nx) - slow * s.vx) / m) * dt
  s.vy += ((push * ny - side * (s.vy - along * ny) - slow * s.vy) / m - pull(s.y, s.vx)) * dt
  s.x += s.vx * dt
  s.y += s.vy * dt

  // Attitude
  const q = dynamicPressure(s)
  const air = Math.min(1, q / 3_000)
  const nose = s.phase === 'escape' ? Math.atan2(s.vx, s.vy) : shieldFirst(s) // the trunk's fins keep the nose forward, without it the heavy end leads
  const off = wrap(s.tilt - nose)
  let turn = 0
  if (s.chutes) s.spin -= (s.tilt * 2 + s.spin * 1.2) * dt // hangs from the lines
  else {
    const most = authority(s) + (s.phase === 'escape' ? 0.5 * s.power : 0)
    if (s.assisted) {
      if (s.phase === 'escape') s.hold = input.steer ? clamp(s.tilt + input.steer * 0.3, -60 * deg, 60 * deg) : s.y < 5_000 && s.on ? Math.max(s.hold, 25 * deg) : s.on ? s.hold : nose // out to sea
      else s.hold = nose + input.steer * LEAN * clamp((0.9 - s.stress) / 0.3, 0, 1) // eases off before the heat gets too much
      const want = clamp(1.6 * wrap(s.hold - s.tilt), -0.7, 0.7)
      turn = clamp((want - s.spin) * 5, -most, most)
    } else turn = input.steer * Math.min(most, 0.25)
    s.spin += (turn - air * (0.25 * Math.sin(off) + 0.6 * s.spin)) * dt
  }
  s.rcs = turn / authority(s)
  s.tilt = wrap(s.tilt + s.spin * dt)

  s.stress = s.phase === 'escape' ? 0 : ((q * sp) / v.loadLimit) * (1 + 2.5 * (1 - Math.cos(off)) / (1 - Math.cos(45 * deg)))
  if (s.stress > 1) return fail(s, 'Burned up', 'Heat got around the shield. Keep it facing the airflow.')

  s.impactAge += dt
  if (s.impactAge > 0.1) {
    s.impact = splashPoint(s)
    s.impactAge = 0
  }
  if (s.phase === 'escape' && !s.on && s.vy < 0) {
    s.trunk = false
    enter(s, s.y > TRUNK_DROP ? 'reentry' : 'splashdown')
  } else if (s.phase === 'reentry' && s.y < TRUNK_DROP) {
    if (s.only && !s.escaped) {
      const miss = Math.abs(s.impact - v.target.x)
      return succeed(s, 'Through the heat', 'The parachutes are next.', [{ label: 'Predicted miss', value: metres(miss), points: points(miss, 300, 10_000) }])
    }
    enter(s, 'splashdown')
  }
  if (baseY(s) <= 0) splash(s)
}

/** Where it comes down if nobody steers. */
function splashPoint(s: State): number {
  const m = mass(s), area = v.dragDown + cloth(s)
  let { x, y, vx, vy } = s
  for (let i = 0; i < 4000 && y > 0; i++) {
    const dt = y > 70_000 ? 1 : 0.25
    const slow = Math.min(0.9, ((0.5 * airDensity(y) * Math.hypot(vx, vy) * area) / m) * dt)
    vx -= vx * slow
    vy -= vy * slow + pull(y, vx) * dt
    x += vx * dt
    y += vy * dt
  }
  return x
}

const metres = (d: number) => (d < 1000 ? `${d.toFixed(0)} m` : `${(d / 1000).toFixed(1)} km`)

function splash(s: State) {
  const sink = -s.vy
  const sea = baseX(s) > COAST_X
  if (sink > v.limits.sink) return fail(s, sea ? 'Hit the water' : 'Hit the ground', s.chutes === 2 ? `The main parachutes had no time to open, and it came down at ${sink.toFixed(0)} m/s.` : `It came down at ${sink.toFixed(0)} m/s without its main parachutes.`)
  const speedLine: ScoreLine = { label: sea ? 'Splashdown speed' : 'Landing speed', value: `${sink.toFixed(1)} m/s`, points: points(sink, 8, 12) }
  if (s.escaped) succeed(s, 'Crew safe', sea ? 'The capsule is floating off the coast.' : 'The capsule came down on land, which is a hard bump for the crew.', [
    ...(s.reaction ? [{ label: 'Reaction time', value: `${s.reaction.toFixed(1)} s`, points: points(s.reaction, 0.8, 4) }] : []),
    { label: 'Down at sea', value: sea ? 'Yes' : 'No', points: +sea },
    speedLine,
  ])
  else {
    const miss = Math.abs(baseX(s) - v.target.x)
    const flown = (leg: Leg) => LEGS[s.part].indexOf(leg) >= LEGS[s.part].indexOf(s.from)
    const timing = (points(Math.abs(s.drogueAt - DROGUES.height), 400, 2_500) + points(Math.abs(s.mainsAt - MAINS.height), 200, 1_500)) / 2
    succeed(s, 'Splashdown', s.part === 'cargo' ? 'The cargo is home.' : 'The crew is home.', [
      { label: 'Distance from the target', value: metres(miss), points: points(miss, 500, 15_000) },
      { label: 'Parachutes opened at', value: `${(s.drogueAt / 1000).toFixed(1)} and ${(s.mainsAt / 1000).toFixed(1)} km`, points: timing },
      speedLine,
      ...(flown('climb') ? [orbitLine(s)] : []),
      ...(flown('docking') ? [dockLine(s)] : []),
      ...(flown('retro') ? [burnLine(s)] : []),
    ])
  }
  Object.assign(s, { vx: 0, vy: 0, spin: 0, rcs: 0, on: false, power: 0 })
}

export function guideDragon(s: State, g: Guide): Guide {
  const press = (engine: boolean, cue: string) => Object.assign(g, { engine, cue, urgent: true })
  if (s.phase === 'docking') {
    g.tilt = s.tilt
    g.cue = s.docked > 0 ? 'Docked. Welcome aboard' : dockCue(s)
    if (s.docked > 0 && s.part === 'cargo') g.cue = 'Docked. The cargo has arrived'
    return g
  }
  if (s.phase === 'retro') {
    const over = (s.impact - v.target.x) / DEORBIT_REACH // m/s
    const way = Math.sign(over) || 1, left = Math.abs(over)
    g.tilt = 90 * deg * way
    g.throttle = left < 12 ? v.minThrottle : 1
    const lead = ((fullThrust(v, s.engines, s.y) * s.power) / mass(s)) * 0.22 // the thrusters take a moment to die down
    if (s.trunk) press(true, 'Press Space to drop the trunk')
    else if (s.on) {
      if (left < lead + 0.2 || Math.abs(s.tilt - g.tilt) > 90 * deg) press(false, 'Press Space to stop braking')
      else g.cue = left < 12 ? 'Throttle down, get ready to stop' : 'Brake until the landing point reaches the target'
    } else if (Math.abs(s.tilt - g.tilt) < 10 * deg) press(true, 'Press Space to brake out of orbit')
    else g.cue = 'Turn to the marker'
    return g
  }
  if (s.phase === 'escape') {
    g.tilt = s.y < 5_000 && s.on ? 25 * deg : Math.atan2(s.vx, s.vy)
    g.cue = s.on ? 'Escaping! Lean out to sea' : 'Coasting to the top'
    return g
  }
  if (s.chutes === 2) {
    g.cue = s.chuteAge < MAINS.open ? 'Main parachutes are opening' : 'Four good parachutes. Ready for the water'
    return g
  }
  if (s.chutes === 1) {
    if (s.chuteAge > STRETCH && s.y < MAINS.height + 100) press(true, 'Press Space for the main parachutes')
    else g.cue = 'Small parachutes are out. Get ready for the main ones'
    return g
  }
  const miss = s.impact - v.target.x
  const lean = s.escaped ? 0 : clamp(-miss / clamp(s.y / 150, 40, 350), -18, 18) * deg
  g.tilt = wrap(shieldFirst(s) + lean)
  if (s.phase === 'splashdown' && s.y < DROGUES.height + 150 && speed(s) < DROGUES.fastest * 0.95) press(true, 'Press Space for the small parachutes')
  else g.cue = s.escaped ? 'Turning the heat shield down'
    : Math.abs(miss) < v.limits.miss * 0.8 ? (s.y < 9_000 ? 'Get ready for the parachutes' : 'On target. Keep the heat shield forward')
    : miss < 0 ? 'Hold D to fly farther' : 'Hold A to come down sooner'
  return g
}

/** The autopilot's hands on the way down. */
export function flyDragon(s: State, g: Guide): Input {
  const engine = g.engine !== s.on && s.phase === 'splashdown'
  const error = wrap(g.tilt - s.tilt)
  if (s.assisted) return { steer: s.phase === 'escape' ? 0 : clamp(wrap(g.tilt - shieldFirst(s)) / LEAN, -1, 1), throttle: 0, engine }
  return { steer: clamp((clamp(1.6 * error, -0.7, 0.7) - s.spin) * 8, -1, 1), throttle: 0, engine }
}
