// Flight model. Everything happens in one vertical plane: x is downrange (east), y is up.
// (x, y) is the booster's centre of mass; tilt 0 is upright, positive leans east.
import { COAST_X, deg, TOWER_HALF, TOWER_X, VEHICLES, type Vehicle, type VehicleId } from './vehicles.ts'

export type Part = 'full' | 'ascent' | 'boostback' | 'descent' | 'final' | 'return'
export type Phase = 'pad' | 'ascent' | 'staging' | 'boostback' | 'descent' | 'landing'

export interface Input {
  steer: number // -1 tilts west, 1 tilts east
  throttle: number // -1 down, 1 up
  engine: boolean // true on the step where Space was pressed
}

export interface ScoreLine {
  label: string
  value: string
  points: number // 0..1
}

export interface Result {
  ok: boolean
  title: string
  reason: string
  score: number // 0..100
  lines: ScoreLine[]
}

export interface State {
  id: VehicleId
  part: Part
  assisted: boolean
  phase: Phase
  phaseTime: number
  t: number
  x: number
  y: number
  vx: number
  vy: number
  tilt: number
  spin: number
  rcs: number // thruster firing on the way home, -1..1, positive turns east
  fins: number // how far a booster's grid fins are turned, -1..1, positive turns east
  hold: number // tilt the assisted autopilot holds
  prop: number
  on: boolean
  throttle: number
  power: number // actual engine output, lags the throttle
  engines: number
  auto: boolean // the autopilot flies the landing: on the tower it comes down in one burn, without the assisted hover
  hovering: boolean // assisted hover hold is active
  upper: { x: number; y: number; vx: number; vy: number; tilt: number } | null
  impact: number // predicted landing x with engines off
  impactAge: number
  pathError: number // summed ascent tilt error, rad·s
  stress: number // 0..1, breaks at 1
  result: Result | null
}

export const DT = 1 / 120
const G0 = 9.81
const EARTH = 6_371_000
const FLIP_DRIFT = 150 // metres the ship travels east while its engines swing it upright
export const BOOSTBACK_TOLERANCE = 5_000

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const airDensity = (y: number) => 1.225 * Math.exp(-Math.max(0, y) / 7600)
export const gravity = (y: number) => G0 * (EARTH / (EARTH + y)) ** 2
export const mass = (s: State) => {
  const v = VEHICLES[s.id]
  return v.dry + s.prop + (s.upper ? 0 : v.upperMass)
}
export const baseX = (s: State) => s.x - Math.sin(s.tilt) * VEHICLES[s.id].ref
export const baseY = (s: State) => s.y - Math.cos(s.tilt) * VEHICLES[s.id].ref
export const speed = (s: State) => Math.hypot(s.vx, s.vy)
export const dynamicPressure = (s: State) => 0.5 * airDensity(s.y) * (s.vx ** 2 + s.vy ** 2)
export const fullThrust = (v: Vehicle, engines: number, y: number) =>
  engines * v.engineThrust * (1 + (v.vacuumGain - 1) * (1 - airDensity(y) / 1.225))

export const ascentTilt = (v: Vehicle, y: number) =>
  y < v.turn.start ? 0 : v.turn.max * (1 - Math.exp(-(y - v.turn.start) / v.turn.scale))

/** On the way home: the booster after staging, or the ship. */
export const returning = (s: State) => s.upper !== null || s.id === 'ship'
/** The tilt that puts the ship's belly square to the airflow. */
export const bellyFirst = (s: State) => Math.atan2(-s.vy, s.vx)

/** Angular acceleration the rocket can command right now, rad/s². */
export function authority(s: State): number {
  const c = VEHICLES[s.id].control
  const fins = returning(s) ? c.fins * Math.min(1, dynamicPressure(s) / 20_000) : 0
  return c.rcs + c.gimbal * s.power + fins
}

export function onPad(id: VehicleId, part: Part, assisted: boolean): State {
  const v = VEHICLES[id]
  return {
    id, part, assisted, phase: 'pad', phaseTime: 0, t: 0,
    x: 0, y: v.launchBase + v.ref, vx: 0, vy: 0, tilt: 0, spin: 0, rcs: 0, fins: 0, hold: 0,
    prop: v.prop, on: false, throttle: 1, power: 0, engines: v.engines.ascent, auto: false, hovering: false,
    upper: null, impact: 0, impactAge: 0, pathError: 0, stress: 0, result: null,
  }
}

/** How far off centre still counts. Assisted widens the tower catch. */
export const missLimit = (s: State) => s.assisted && s.id !== 'falcon' ? 8 : VEHICLES[s.id].limits.miss

/** West of the arms, so the way there leads over the tower. */
const behindTower = (s: State) => s.id !== 'falcon' && s.x < VEHICLES[s.id].target.x - 10

/** The autopilot is braking for the arms. It steers directly, without the help a player gets. */
export const autoland = (s: State) => s.auto && s.on && s.phase === 'landing' && s.id !== 'falcon'

/** Slow enough in an assisted landing that A/D sets the sideways speed, and letting go stops the drift. */
export const gliding = (s: State) =>
  s.assisted && s.on && s.phase === 'landing' && !autoland(s) && (s.hovering || (s.id === 'falcon' && s.vy > -45))

/** Sideways speed while A or D is held, m/s: brisk far from the target, gentle beside it. */
export const glideSpeed = (s: State) => clamp(0.12 * Math.abs(s.x - VEHICLES[s.id].target.x), 3, 12)

/** Sideways braking an assisted tower landing needs right now to stop short of the tower, m/s². 0 when there is room. */
function towerGuard(s: State): number {
  if (!s.assisted || !s.on || s.phase !== 'landing' || s.id === 'falcon' || s.vx > -4 || s.x < 0 || s.y > 2500) return 0
  const need = s.vx ** 2 / (2 * Math.max(4, s.x - (s.hovering ? 6 : 20)))
  return need > 3.5 || (s.hovering && need > 1) ? need : 0
}

/** Throttle that brings the landing burn to its target speed at its target height. */
export function brakeThrottle(s: State): number {
  const v = VEHICLES[s.id]
  const m = mass(s)
  const sink = -s.vy
  const height = Math.max(0.1, baseY(s) - v.target.y)
  const dragLift = (0.5 * airDensity(s.y) * sink * Math.abs(sink) * v.dragDown) / m / 2 // drag fades with speed: count on half
  const slow = s.id === 'falcon' ? (sink ** 2 - 1.5 ** 2) / (2 * height) : (sink ** 2 - 40 ** 2) / (2 * Math.max(20, height - (!s.assisted ? 130 : behindTower(s) ? 350 : 190)))
  return clamp((slow + gravity(s.y) - dragLift) / (fullThrust(v, s.engines, s.y) / m), v.minThrottle, 1)
}

/** The ship at the edge of the atmosphere, falling toward the tower from the west. */
export function onEntry(assisted: boolean): State {
  const s = onPad('ship', 'return', assisted)
  Object.assign(s, { phase: 'descent', y: 72_000, vx: 2300, vy: -420 })
  s.tilt = s.hold = bellyFirst(s)
  s.x = VEHICLES.ship.target.x - predictImpact(s) - 4000 // starts 4 km short, for the pilot to correct
  s.impact = predictImpact(s)
  return s
}

/** Coasts to the ground with drag, plus Falcon's planned entry burn, and returns the landing x. */
export function predictImpact(s: State): number {
  const v = VEHICLES[s.id]
  const m = mass(s)
  let { x, y, vx, vy } = s
  y -= v.ref
  const area = s.id === 'ship' ? v.lift : v.dragDown
  for (let i = 0; i < 3000 && y > v.target.y; i++) {
    const dt = y > 60_000 ? 1 : 0.25
    const sp = Math.hypot(vx, vy)
    let slow = (0.5 * airDensity(y) * sp * area) / m
    if (v.entryBurn && vy < 0 && y < v.entryBurn.start && y > 25_000 && sp > v.entryBurn.endSpeed)
      slow += fullThrust(v, v.engines.entry, y) / m / sp
    vx -= vx * slow * dt
    vy -= (vy * slow + gravity(y)) * dt
    x += vx * dt
    y += vy * dt
  }
  return s.id === 'ship' && !s.on ? x + FLIP_DRIFT : x
}

/** How much faster than real time the game should run: long quiet stretches are sped up. */
export function timeWarp(s: State): number {
  if (s.phase === 'ascent') return s.y > 1500 ? 2 : 1
  if (s.phase !== 'descent' || s.on) return 1
  if (s.id === 'ship') return s.y > 4000 ? 2 : 1
  const wake = VEHICLES[s.id].entryBurn ? 66_000 : 30_000
  if (s.vy > 0 || s.y > wake + 20_000) return 10
  return s.y > wake ? 4 : s.y > 12_000 ? 2 : 1
}

function enter(s: State, phase: Phase) {
  s.phase = phase
  s.phaseTime = 0
  if (phase === 'landing' || phase === 'boostback') s.throttle = 1
}

function fail(s: State, title: string, reason: string) {
  if (s.prop <= 0 && -s.vy > VEHICLES[s.id].limits.sink && s.phase === 'landing') {
    title = 'Out of fuel'
    reason = `The tanks ran dry and it came down at ${(-s.vy).toFixed(0)} m/s.`
  }
  s.on = false
  s.result = { ok: false, title, reason, score: 0, lines: [] }
}

function succeed(s: State, title: string, reason: string, lines: ScoreLine[]) {
  const score = Math.round((100 * lines.reduce((a, l) => a + l.points, 0)) / lines.length)
  s.result = { ok: true, title, reason, score, lines }
}

const points = (value: number, perfect: number, worst: number) =>
  clamp((worst - value) / (worst - perfect), 0, 1)

const tonnes = (kg: number) => `${(kg / 1000).toFixed(kg < 100_000 ? 1 : 0)} t`

/** Near the end of the ascent fuel the engine key separates the stages instead of switching the engines. */
export const canSeparate = (s: State) => s.phase === 'ascent' && s.prop < VEHICLES[s.id].reserve * 1.25

export function step(s: State, input: Input, dt = DT) {
  if (s.result) return
  const v = VEHICLES[s.id]
  s.phaseTime += dt
  if (s.phase !== 'pad') s.t += dt

  // Engines and staging
  if (input.engine) {
    if (canSeparate(s)) {
      s.on = false
      enter(s, 'staging')
    } else if (s.phase !== 'staging' && (s.on || s.prop > 0)) s.on = !s.on
  }
  if (s.phase === 'ascent' || s.phase === 'pad') s.engines = v.engines.ascent
  else if (s.phase === 'boostback') s.engines = v.engines.boostback
  else if (s.phase === 'descent') s.engines = v.engines.entry
  else if (s.phase === 'landing' && s.engines !== v.engines.final)
    s.engines = s.on && speed(s) < 45 && Math.abs(s.tilt) < 0.3 ? v.engines.final : v.engines.landing

  const m = mass(s)
  const g = gravity(s.y)
  const maxThrust = fullThrust(v, s.engines, s.y)
  s.throttle = clamp(s.throttle + input.throttle * 0.55 * dt, v.minThrottle, 1)

  const height = baseY(s) - v.target.y
  const assisted = s.assisted && !autoland(s)
  s.hovering =
    assisted && s.on && s.phase === 'landing' && s.id !== 'falcon' &&
    s.engines === v.engines.final
  if (s.hovering) {
    const behind = behindTower(s) // stay above the tower until past it
    const settle = -clamp((height - (behind ? 170 - v.target.y : 35)) * 0.22, 0, 30) // comes down by itself, then waits above the arms
    const want = input.throttle > 0 ? 5 : input.throttle < 0 && !behind ? Math.min(settle, -clamp(height / 5, 3, 12)) : settle
    s.throttle = clamp((m * (g + 1.5 * (want - s.vy))) / (maxThrust * Math.cos(s.tilt)), v.minThrottle, 1)
  } else if (assisted && s.on && s.phase === 'landing')
    s.throttle = clamp(brakeThrottle(s) + input.throttle * 0.25, v.minThrottle, 1)

  s.power += ((s.on ? s.throttle : 0) - s.power) * (1 - Math.exp(-dt / 0.22))
  if (!s.on && s.power < 0.01) s.power = 0
  s.prop -= ((s.engines * v.engineThrust) / (v.isp * G0)) * s.power * dt * (s.assisted && s.phase === 'landing' ? 0.5 : 1) // assisted landings get twice the burn time
  if (s.prop <= 0) {
    s.prop = 0
    s.on = false
    s.power = 0
  }

  if (s.phase === 'pad') {
    if (s.power > 0.93) enter(s, 'ascent')
    return
  }

  // Forces
  const ax = Math.sin(s.tilt)
  const ay = Math.cos(s.tilt)
  const sp = speed(s)
  const rhoV = 0.5 * airDensity(s.y) * sp
  const along = s.vx * ax + s.vy * ay
  const sideX = s.vx - along * ax
  const sideY = s.vy - along * ay
  const drag = rhoV * along * (along > 0 ? v.dragUp : v.dragDown)
  const thrust = maxThrust * s.power
  s.vx += ((thrust * ax - drag * ax - rhoV * sideX * v.lift) / m) * dt
  s.vy += ((thrust * ay - drag * ay - rhoV * sideY * v.lift) / m - g) * dt
  s.x += s.vx * dt
  s.y += s.vy * dt

  // Attitude
  const q = rhoV * sp
  const air = Math.min(1.5, q / 25_000)
  const sinAlpha = sp > 1 ? (s.vy * ax - s.vx * ay) / sp : 0 // > 0: nose is east of the velocity
  const wind = s.id === 'ship' ? 0 : s.upper ? 0.12 * sinAlpha : 0.04 * sinAlpha // the booster weathervanes, the full stack diverges
  let turn = authority(s)
  if (assisted) {
    const rate = s.phase === 'boostback' || (s.phase === 'descent' && q < 2000) ? 0.36
      : s.id === 'ship' && s.phase === 'landing' && Math.abs(s.tilt) > 0.35 ? 0.55 : 0.16 // the flip
    let want: number
    const lean = (s.id === 'ship' ? 24 : 14) * deg
    const falling = s.id === 'ship' && !s.on // let go, and the ship turns its belly back to the airflow
    const guard = towerGuard(s)
    if (guard) {
      s.hold = clamp((1.2 * guard * m) / Math.max(thrust, m), 0, 15 * deg)
      want = clamp(1.6 * (s.hold - s.tilt), -0.25, 0.25)
    } else if (gliding(s)) {
      const most = (s.id === 'falcon' ? clamp(height * 0.1, 1.5, 10) : Math.abs(s.vx) > 5 || Math.abs(s.x - v.target.x) > 40 ? 10 : 5) * deg // nearly upright at the end: leaning swings the base about
      s.hold = clamp((0.4 * (input.steer * glideSpeed(s) - s.vx) * m) / Math.max(thrust, m), -most, most)
      want = clamp(1.6 * (s.hold - s.tilt), -0.2, 0.2)
    } else if (input.steer && !(s.phase === 'landing' && s.on && s.tilt * input.steer > lean)
      && !(falling && (s.tilt - bellyFirst(s)) * input.steer > 20 * deg)) {
      want = input.steer * rate
      s.hold = s.tilt + s.spin * 0.25
    } else {
      if (s.phase === 'landing' && s.on) s.hold = 0
      else if (falling) s.hold = bellyFirst(s)
      want = clamp(1.6 * (s.hold - s.tilt), -rate, rate)
    }
    if (s.upper && s.vy < 0 && q > 5000) { // a returning booster is kept from leaning until it breaks
      const lean = Math.asin(clamp((0.55 * v.bendLimit) / q, 0, 1))
      const back = Math.atan2(-s.vx, -s.vy)
      s.hold = clamp(s.hold, back - lean, back + lean)
      if (Math.abs(s.tilt + s.spin * 0.6 - back) > lean) want = clamp(1.6 * (clamp(s.tilt, back - lean, back + lean) - s.tilt), -rate, rate)
    }
    turn = clamp((want - s.spin) * 5 - wind * air, -turn, turn)
  } else {
    turn = input.steer * (autoland(s) ? turn : Math.min(turn, 0.2))
  }
  // Thrusters steer in thin air. As the air thickens the flaps or fins take over, and hand back when the rocket is slow.
  const effort = returning(s) ? turn / authority(s) : 0
  s.rcs = effort * (1 - clamp(q / (s.id === 'ship' ? 3000 : 20_000), 0, 1))
  s.fins = s.id === 'ship' ? 0 : effort * clamp((q - 1500) / 5000, 0, 1)
  s.spin += (turn + wind * air - (returning(s) ? 0.35 : 0.1) * air * s.spin) * dt
  s.tilt += s.spin * dt
  if (s.tilt > Math.PI) { s.tilt -= 2 * Math.PI; s.hold -= 2 * Math.PI }
  if (s.tilt < -Math.PI) { s.tilt += 2 * Math.PI; s.hold += 2 * Math.PI }

  const bend = (q * Math.abs(sinAlpha)) / (s.upper ? v.bendLimit * 1.8 : v.bendLimit)
  // The ship's tiles only cover the belly: the further it turns from the airflow, the more heat gets in.
  const load = s.id === 'ship' ? ((q * sp) / v.loadLimit) * (1 + 5 * (1 + sinAlpha)) : s.upper ? q / v.loadLimit : 0
  s.stress = Math.max(bend, load)
  if (bend > 1) return fail(s, 'Broke apart', 'Flying sideways to the airflow at this speed tore the rocket apart.')
  if (load > 1 && s.id === 'ship')
    return fail(s, 'Burned up', 'Heat got past the tiles. Keep the belly facing the airflow.')
  if (load > 1) return fail(s, 'Broke apart', v.entryBurn
    ? 'It hit thick air too fast. Use the entry burn to slow down first.'
    : 'It hit thick air too fast.')

  s.impactAge += dt
  if (returning(s) && s.impactAge > 0.1) {
    s.impact = predictImpact(s)
    s.impactAge = 0
  }
  if (s.upper) moveUpper(s, dt)

  progress(s, v, dt)
  if (!s.result) contact(s, v)
}

function moveUpper(s: State, dt: number) {
  const u = s.upper!
  const push = 11
  u.vx += Math.sin(u.tilt) * push * dt
  u.vy += (Math.cos(u.tilt) * push - gravity(u.y)) * dt
  u.x += u.vx * dt
  u.y += u.vy * dt
  u.tilt = Math.min(80 * deg, u.tilt + 0.004 * dt)
}

/** Phase changes and the ends of single-part missions. */
function progress(s: State, v: Vehicle, dt: number) {
  const base = baseY(s)
  if (s.phase === 'ascent') {
    s.pathError += Math.abs(s.tilt - ascentTilt(v, base)) * dt
    if (s.prop < v.reserve * 0.6)
      fail(s, 'No fuel to return', 'The booster kept burning past the separation cue.')
  } else if (s.phase === 'staging' && s.phaseTime > 1.4) {
    if (speed(s) < 1000 || base < 40_000)
      return fail(s, 'Too slow for orbit', 'The upper stage needs more speed and height. Follow the tilt marker.')
    const ax = Math.sin(s.tilt)
    const ay = Math.cos(s.tilt)
    s.upper = { x: s.x, y: s.y, vx: s.vx + ax * 3, vy: s.vy + ay * 3, tilt: s.tilt }
    s.vx -= ax * 3
    s.vy -= ay * 3
    s.impact = predictImpact(s)
    enter(s, 'boostback')
    if (s.part === 'ascent') {
      const error = s.pathError / s.t / deg
      succeed(s, 'Stage separation', 'The upper stage is on its way to orbit.', [
        { label: 'Path error', value: `${error.toFixed(1)}°`, points: points(error, 1, 12) },
        { label: 'Fuel left to return', value: tonnes(s.prop), points: points(-s.prop / v.reserve, -0.97, -0.6) },
      ])
    }
  } else if (s.phase === 'boostback') {
    const miss = Math.abs(s.impact - v.target.x)
    if (!s.on && s.power < 0.05 && miss < BOOSTBACK_TOLERANCE) {
      enter(s, 'descent')
      if (s.part === 'boostback')
        succeed(s, 'On course for home', 'The booster is falling back toward the landing site.', [
          { label: 'Predicted miss', value: `${(miss / 1000).toFixed(1)} km`, points: points(miss, 700, BOOSTBACK_TOLERANCE) },
          { label: 'Fuel left', value: tonnes(s.prop), points: points(-s.prop / v.reserve, -0.38, -0.1) },
        ])
    } else if (s.vy < 0 && base < 70_000) {
      if (s.part === 'boostback') fail(s, 'Missed the way home', 'The booster fell back before it was aimed at the landing site.')
      else enter(s, 'descent')
    }
  } else if (s.phase === 'descent' && base < v.landingAltitude) enter(s, 'landing')
}

/** Touchdown, tower catch and collisions. */
function contact(s: State, v: Vehicle) {
  const bx = baseX(s)
  const by = baseY(s)
  const topX = s.x + Math.sin(s.tilt) * (v.length - v.ref)
  const miss = Math.abs(bx - v.target.x)
  const limits = { ...v.limits, miss: missLimit(s) }
  const tower = s.id !== 'falcon'

  if (tower && by < 146 && Math.min(bx, topX) - v.radius < TOWER_X + TOWER_HALF && Math.max(bx, topX) > TOWER_X - 30)
    return fail(s, 'Hit the tower', 'It drifted west into the launch tower.')

  const home = returning(s)
  if (home && s.vy < 0 && by <= v.target.y && by > v.target.y - 3 && miss <= limits.miss * (tower ? 1.4 : 1)) {
    const problem =
      -s.vy > limits.sink ? `It came down at ${(-s.vy).toFixed(1)} m/s. The limit is ${limits.sink} m/s.`
      : Math.abs(s.vx) > limits.drift ? `It was drifting sideways at ${Math.abs(s.vx).toFixed(1)} m/s. The limit is ${limits.drift} m/s.`
      : Math.abs(s.tilt) > limits.tilt ? `It was tilted ${(Math.abs(s.tilt) / deg).toFixed(1)}°. The limit is ${(limits.tilt / deg).toFixed(0)}°.`
      : miss > limits.miss ? `It was ${miss.toFixed(1)} m off centre, too far for the arms.`
      : null
    if (problem) return fail(s, tower ? 'Catch failed' : 'Hard landing', problem)
    const sink = -s.vy
    const tilt = Math.abs(s.tilt) / deg
    const goodFuel = s.id === 'ship' ? 15_000 : tower ? 70_000 : 5_000
    s.on = false
    s.power = 0
    succeed(s, tower ? 'Caught by the tower' : 'Landed', `${v.name.split(' +')[0]} is home.`, [
      { label: 'Vertical speed', value: `${sink.toFixed(1)} m/s`, points: points(sink, 1.5, limits.sink * 1.4) },
      { label: 'Tilt', value: `${tilt.toFixed(1)}°`, points: points(tilt, 0.5, (limits.tilt / deg) * 1.4) },
      { label: 'Distance from centre', value: `${miss.toFixed(1)} m`, points: points(miss, limits.miss * 0.1, limits.miss * 1.3) },
      { label: 'Fuel left', value: tonnes(s.prop), points: points(-s.prop, -goodFuel, 0) },
    ])
    s.vx = s.vy = s.spin = 0
    return
  }

  const floor = Math.abs(bx) < 12 && (home ? tower : s.vy < 0) ? v.launchBase : home && !tower && miss <= limits.miss ? v.target.y - 3 : 0.5
  if (by > floor && s.y > v.radius) return
  if (!home) return fail(s, 'Lost the rocket', 'It hit the ground during launch.')
  if (s.prop <= 0) return fail(s, 'Out of fuel', 'The tanks ran dry before touchdown.')
  if (bx > COAST_X) return fail(s, 'Lost at sea', `It hit the water ${(miss / 1000).toFixed(1)} km from the target.`)
  if (-s.vy > 40) return fail(s, 'Hit the ground', `It came down at ${(-s.vy).toFixed(0)} m/s. Light the engines earlier.`)
  if (tower) return fail(s, 'Missed the arms', `It was ${miss.toFixed(0)} m from the catch point when it passed the arms.`)
  fail(s, 'Missed the pad', `It hit the ground ${miss.toFixed(0)} m from the centre of the pad.`)
}
