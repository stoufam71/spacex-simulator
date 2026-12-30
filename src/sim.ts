// Flight model. Everything happens in one vertical plane: x is downrange (east), y is up.
// (x, y) is the booster's centre of mass; tilt 0 is upright, positive leans east.
import { approach, canEscape, escape, stepDragon } from './dragon.ts'
import { meet, stepMoon } from './moon.ts'
import { COAST_X, deg, TOWER_HALF, TOWER_X, VEHICLES, type Vehicle, type VehicleId } from './vehicles.ts'

export type Part = 'full' | 'return' | 'launch' | 'moon' | 'crew' | 'cargo' | 'escape'
export type Leg = 'ascent' | 'boostback' | 'descent' | 'landing' | 'climb' | 'satellites' | 'deorbit' | 'entry' | 'flop' | 'refuel' | 'tli' | 'capture' | 'braking' | 'touchdown' | 'docking' | 'retro' | 'reentry' | 'splashdown'
/** What each mission is made of, in order. A flight can start at any leg, and can be that leg only. */
export const LEGS: Record<Part, Leg[]> = {
  full: ['ascent', 'boostback', 'descent', 'landing'],
  return: ['entry', 'flop', 'landing'],
  launch: ['ascent', 'climb', 'satellites', 'deorbit', 'entry', 'flop', 'landing'],
  moon: ['ascent', 'climb', 'refuel', 'tli', 'capture', 'braking', 'touchdown'],
  crew: ['ascent', 'climb', 'docking', 'retro', 'reentry', 'splashdown'],
  cargo: ['ascent', 'climb', 'docking', 'retro', 'reentry', 'splashdown'],
  escape: ['ascent', 'splashdown'], // the rocket fails on the way up
}
export type Phase = 'pad' | 'ascent' | 'staging' | 'boostback' | 'descent' | 'landing' | 'orbit' | 'deploy' | 'deorbit' | 'climb' | 'refuel' | 'tli' | 'capture' | 'braking' | 'touchdown' | 'docking' | 'retro' | 'reentry' | 'splashdown' | 'escape'

export interface Input {
  steer: number // -1 tilts west, 1 tilts east
  throttle: number // -1 down, 1 up
  engine: boolean // true on the step where Space was pressed
  escape?: boolean // true on the step where E was pressed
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
  from: Leg // where the flight started
  only: boolean // it ends after that leg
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
  gimbal: number // an upper stage's engines swivelled to steer it, the same way
  fins: number // how far a booster's grid fins are turned, -1..1, positive turns east
  hold: number // tilt the assisted autopilot holds
  steered: boolean // the player has turned the ship during this climb
  skipped: Phase | null // the last phase a short flight tried to cut a quiet stretch from
  resumed: number // when that cut ended, flight time
  prop: number
  on: boolean
  throttle: number
  power: number // actual engine output, lags the throttle
  engines: number
  auto: boolean // the autopilot flies the landing: on the tower it comes down in one burn, without the assisted hover
  hovering: boolean // assisted hover hold is active
  upper: { x: number; y: number; vx: number; vy: number; tilt: number; age: number } | null // age: seconds since the stages parted
  impact: number // predicted landing x with engines off
  impactAge: number
  pathError: number // summed ascent tilt error, rad·s
  stress: number // 0..1, breaks at 1
  door: number // satellite door, or Dragon's nose cap: 0 closed, 1 open
  sats: number // satellites still aboard
  lost: number // satellites that hit the door
  burned: number // released toward the Earth: they fall and burn up
  gone: number // released toward space: they leave the Earth
  sinceRelease: number // seconds
  burnMiss: number // metres the deorbit burn aimed beside the tower
  orbitError: number // metres the climb ended above or below the planned orbit
  depot: { x: number; y: number } | null // the tanker or the space station's port, while close to it
  docked: number // seconds since docking, 0 before
  dockSpeed: number
  pushX: number // thrusters moving the ship to the tanker or the station, m/s²
  pushY: number
  moonMiss: number // metres the Moon burn aimed too high or low
  lowPoint: number // height of the low point of the lunar orbit
  trunk: boolean // Dragon still has its trunk
  chutes: 0 | 1 | 2 // Dragon's parachutes: none, the two small ones, the four main ones
  chuteAge: number // seconds since the last ones opened
  drogueAt: number // heights the small and the main ones opened at
  mainsAt: number
  failAt: number // seconds after liftoff the rocket fails in the escape test
  broken: number // seconds since it failed
  escaped: boolean // the capsule fired itself off the rocket
  reaction: number // seconds it took after the failure
  result: Result | null
}

export const DT = 1 / 120
const G0 = 9.81
export const EARTH = 6_371_000
const FLIP_DRIFT = 150 // metres the ship travels east while its engines swing it upright
export const BOOSTBACK_TOLERANCE = 5_000

// Orbit is simplified: the height never changes and only the speed along it counts.
export const ORBIT_HEIGHT = 275_080
export const ORBIT_SPEED = 7_740
const ORBIT_START = 35 * 60 // seconds after liftoff
export const ORBIT_PROP = 53_000 // for the deorbit burn and the landing, kept in tanks of its own
export const CLIMB_PROP = 1_150_000 // less than the real ship's, for a climb that isn't too long
const CLIMB_G = 35 // m/s², the engines throttle back by themselves to stay below this
const DEORBIT = 100 // m/s to brake for a landing at the tower
export const DEORBIT_REACH = 4_000 // metres the landing point moves for each m/s
export const DEORBIT_TOLERANCE = 15_000
export const SATS = 24 // as on Flight 16
const BREAKUP = 4 // seconds a failed rocket holds together
export const DEPLOY_TILT = 0 // upright, engines toward the Earth, as filmed on Flights 14 and 15. The satellites leave sideways, one by one
const AIMED = 30 * deg // the door points this far up or down before a satellite leaves its orbit. A real push is far too weak for that
const ALIGNED = 5 * deg
const RELEASE_TIME = 2 // seconds between satellites
export const SAFE_SPIN = 0.03 // rad/s, a satellite hits the door above this

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const airDensity = (y: number) => 1.225 * Math.exp(-Math.max(0, y) / 7600)
/** Close to the Moon, where heights are above its ground and there is no air. */
export const atMoon = (s: State) => s.phase === 'capture' || s.phase === 'braking' || s.phase === 'touchdown'
/** The legs with a flight model of their own, in moon.ts. */
export const pastOrbit = (s: State) => s.phase === 'refuel' || s.phase === 'tli' || atMoon(s)
export const airAt = (s: State) => (atMoon(s) ? 0 : airDensity(s.y))
export const gravity = (y: number) => G0 * (EARTH / (EARTH + y)) ** 2
export const mass = (s: State) => {
  const v = VEHICLES[s.id]
  return v.dry + s.prop + (s.upper ? 0 : v.upperMass) + (s.trunk ? 1_000 : 0)
}
export const baseX = (s: State) => s.x - Math.sin(s.tilt) * VEHICLES[s.id].ref
export const baseY = (s: State) => s.y - Math.cos(s.tilt) * VEHICLES[s.id].ref
export const speed = (s: State) => Math.hypot(s.vx, s.vy)
export const dynamicPressure = (s: State) => 0.5 * airAt(s) * (s.vx ** 2 + s.vy ** 2)
export const fullThrust = (v: Vehicle, engines: number, y: number) =>
  engines * v.engineThrust * (1 + (v.vacuumGain - 1) * (1 - airDensity(y) / 1.225))

export const ascentTilt = (v: Vehicle, y: number) =>
  y < v.turn.start ? 0 : v.turn.max * (1 - Math.exp(-(y - v.turn.start) / v.turn.scale))

/** On the way home: the booster after staging, or whatever flew on without it. */
export const returning = (s: State) => (s.upper !== null && s.phase !== 'staging') || (s.id !== 'falcon' && s.id !== 'starship')
/** The tilt that puts the ship's belly square to the airflow. */
export const bellyFirst = (s: State) => Math.atan2(-s.vy, s.vx)

/** Angular acceleration the rocket can command right now, rad/s². */
export function authority(s: State): number {
  const c = VEHICLES[s.id].control
  const fins = returning(s) ? c.fins * Math.min(1, dynamicPressure(s) / 20_000) : 0
  return c.rcs + c.gimbal * s.power + fins
}

/** Under way in space, far from any ground. */
export const inSpace = (s: State) => s.phase === 'climb' || inOrbit(s) || s.phase === 'tli' || s.phase === 'capture'
/** The fastest an upper stage is turned in space, rad/s. Real ones take their time: slowest while the engines burn. */
export const turnRate = (s: State) => (s.phase === 'climb' ? 0.06 : 0.1)
/** What a full press gives a player who steers by hand, rad/s². Gentle in space, for everyone. */
export const handTurn = (s: State) => Math.min(authority(s), inSpace(s) ? 0.06 : 0.2)

/** Shares out the turning. An upper stage steers with its engines while they burn, and with gas from its thrusters when it coasts. */
export function shareTurn(s: State, effort: number, engines = s.power > 0.1) {
  const swivel = engines && (s.id === 'upper' || s.id === 'ship' || s.id === 'hls')
  s.gimbal = swivel ? effort : 0
  s.rcs = swivel ? 0 : effort
}

export function onPad(id: VehicleId, part: Part, assisted: boolean): State {
  const v = VEHICLES[id]
  return {
    id, part, from: LEGS[part][0], only: false, assisted, phase: 'pad', phaseTime: 0, t: 0,
    x: 0, y: v.launchBase + v.ref, vx: 0, vy: 0, tilt: 0, spin: 0, rcs: 0, gimbal: 0, fins: 0, hold: 0, steered: false, skipped: null, resumed: -Infinity,
    prop: v.prop, on: false, throttle: 1, power: 0, engines: v.engines.ascent, auto: false, hovering: false,
    upper: null, impact: 0, impactAge: 0, pathError: 0, stress: 0, result: null,
    door: 0, sats: 0, lost: 0, burned: 0, gone: 0, sinceRelease: 0, burnMiss: 0, orbitError: 0,
    depot: null, docked: 0, dockSpeed: 0, pushX: 0, pushY: 0, moonMiss: 0, lowPoint: 0,
    trunk: false, chutes: 0, chuteAge: 0, drogueAt: 0, mainsAt: 0, failAt: part === 'escape' ? 60 : Infinity, broken: 0, escaped: false, reaction: 0,
  }
}

/** How far off centre still counts. Assisted widens the tower catch. */
export const missLimit = (s: State) => s.assisted && s.id !== 'falcon' && s.id !== 'dragon' ? 8 : VEHICLES[s.id].limits.miss

/** West of the arms, so the way there leads over the tower. */
const behindTower = (s: State) => s.id !== 'falcon' && s.x < VEHICLES[s.id].target.x - 10

/** The autopilot is braking for the arms. It steers directly, without the help a player gets. */
export const autoland = (s: State) => s.auto && s.on && s.phase === 'landing' && s.id !== 'falcon'

/** Slow enough in an assisted landing that A/D sets the sideways speed, and letting go stops the drift. */
export const gliding = (s: State) =>
  s.assisted && s.on && (s.phase === 'touchdown' ? s.hovering : s.phase === 'landing' && !autoland(s) && (s.hovering || (s.id === 'falcon' && s.vy > -45)))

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
  enterAir(s, -4000) // starts 4 km short, for the pilot to correct
  return s
}

function enterAir(s: State, miss: number) {
  Object.assign(s, { phase: 'descent', phaseTime: 0, x: 0, y: 72_000, vx: 2300, vy: -420, spin: 0 })
  s.tilt = s.hold = bellyFirst(s)
  s.x = VEHICLES.ship.target.x - predictImpact(s) + miss
  s.impact = predictImpact(s)
}

/** The ship in orbit with its satellites, not yet lined up. */
export function onOrbit(assisted: boolean): State {
  const s = onPad('ship', 'launch', assisted)
  return Object.assign(s, {
    phase: 'orbit', t: ORBIT_START, x: 300_000, y: ORBIT_HEIGHT, vx: ORBIT_SPEED, tilt: 90 * deg, hold: 90 * deg,
    prop: ORBIT_PROP, impact: orbitImpact(ORBIT_SPEED), sats: SATS, sinceRelease: RELEASE_TIME,
  })
}

export const legOf = (s: State): Leg =>
  s.phase === 'pad' || s.phase === 'ascent' || s.phase === 'staging' ? 'ascent'
  : s.phase === 'orbit' || s.phase === 'deploy' ? 'satellites'
  : s.phase === 'descent' && s.id === 'ship' ? (s.y > 20_000 ? 'entry' : 'flop')
  : s.phase === 'escape' ? 'ascent'
  : s.phase === 'reentry' && s.escaped ? 'splashdown'
  : s.phase

export const inOrbit = (s: State) => s.phase === 'orbit' || s.phase === 'deploy' || s.phase === 'deorbit'
const orbitImpact = (vx: number) => VEHICLES.ship.target.x + (vx - ORBIT_SPEED + DEORBIT) * DEORBIT_REACH
export const linedUp = (s: State) => Math.abs(s.tilt - DEPLOY_TILT) < ALIGNED && Math.abs(s.spin) < SAFE_SPIN
/** Where a satellite goes if it is released now. The door is on the ship's west side when it stands upright. */
export const aimOf = (s: State) => Math.sin(s.tilt) > Math.sin(AIMED) ? 'space' : Math.sin(s.tilt) < -Math.sin(AIMED) ? 'earth' : 'orbit'
export const satReady = (s: State) => s.door === 1 && s.sats > 0 && s.sinceRelease >= RELEASE_TIME

/** Height of the upper stage's engine exits above the base of the stack. */
export const upperBase = (id: VehicleId) => VEHICLES[id].length - (id === 'falcon' ? 3 : 0)

/** After separation in a mission that goes on to orbit: the upper stage flies on with full tanks and the booster is on its own. */
function climbOn(s: State) {
  const u = s.upper!
  const id = s.id === 'falcon' ? 'upper' : s.part === 'moon' ? 'hls' : 'ship'
  const along = upperBase(s.id) - VEHICLES[s.id].ref + VEHICLES[id].ref
  Object.assign(s, {
    id, x: u.x + Math.sin(u.tilt) * along, y: u.y + Math.cos(u.tilt) * along, vx: u.vx, vy: u.vy, tilt: u.tilt, hold: u.tilt, steered: false, upper: null,
    prop: id === 'upper' ? VEHICLES.upper.prop : CLIMB_PROP, on: true, throttle: 1, power: id === 'upper' ? 0 : 1, sats: id === 'ship' ? SATS : 0, sinceRelease: RELEASE_TIME,
  })
  enter(s, 'climb')
}

/** The one key in orbit: opens the door, releases a satellite, then works the engine. */
function orbitKey(s: State) {
  if (s.phase === 'orbit') {
    if (linedUp(s)) enter(s, 'deploy')
  } else if (s.phase === 'deploy') {
    if (!satReady(s)) return
    const aim = aimOf(s)
    if (Math.abs(s.spin) > SAFE_SPIN) s.lost++
    else if (aim === 'earth') s.burned++
    else if (aim === 'space') s.gone++
    s.sats--
    s.sinceRelease = 0
  } else if (s.door === 0 && (s.on || s.prop > 0)) s.on = !s.on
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

/** Leans over just enough to be level at the right height when orbital speed is reached. */
export function climbTilt(s: State): number {
  const v = VEHICLES[s.id]
  const accel = (fullThrust(v, s.engines, s.y) * s.throttle) / mass(s)
  const out = v.isp * 9.81 * v.vacuumGain
  const left = Math.max(15, (out / accel) * (1 - Math.exp(-(1.08 * (ORBIT_SPEED - s.vx)) / out))) // seconds
  const rise = (6 * (ORBIT_HEIGHT - s.y)) / left ** 2 - (4 * s.vy) / left + gravity(s.y) - s.vx ** 2 / (EARTH + s.y)
  return Math.acos(clamp(rise / accel, -0.4, 0.75))
}

/** In a long quiet stretch, with at least 10 seconds left before the player has to act again. A short flight skips these. */
export function quiet(s: State): boolean {
  const v = VEHICLES[s.id]
  const far = (height: number) => baseY(s) - height > 10 * Math.max(1, -s.vy)
  if (s.phase === 'climb') {
    const out = v.isp * 9.81 * v.vacuumGain
    const left = ((out * mass(s)) / (fullThrust(v, s.engines, s.y) * s.throttle)) * (1 - Math.exp((s.vx - ORBIT_SPEED) / out)) // seconds
    return s.on && s.phaseTime > 8 && left > 10 // the booster falls away first
  }
  if (s.phase === 'boostback') return s.on && Math.abs(s.impact - v.target.x) > 80_000
  if (s.phase === 'tli' || s.phase === 'capture') return s.on && s.engines > 1
  if (s.phase === 'braking') return s.on && far(4000)
  if (s.phase === 'reentry') return !s.escaped && s.y < 30_000 && far(9000) // past the heat
  if (s.phase === 'splashdown') return s.chutes === 2 && s.chuteAge > 8 && far(0)
  if (s.phase !== 'descent' || s.on) return false
  return s.id === 'ship' ? s.y < 40_000 && far(4000) : s.phaseTime > 3 && (s.vy > 0 || far(v.entryBurn ? 66_000 : 30_000))
}

/** How much faster than real time the game should run: long quiet stretches are sped up. A short flight cuts them instead. */
export function timeWarp(s: State, short = false): number {
  const v = VEHICLES[s.id]
  if (short && (s.t < s.resumed + 12 || (quiet(s) && s.phaseTime < 25))) return 1 // time to look around after a cut, and to get steady before one
  if (s.phase === 'ascent') return s.y < 1500 ? 1 : 2 // not faster: a careless turn in thick air breaks the rocket
  if (s.phase === 'climb') {
    if (s.phaseTime < 8) return 1 // the booster falls away in real time
    if (s.assisted || Math.abs(s.spin) < 0.03) return 12
    return s.id === 'upper' ? 4 : 2 // time to stop the turn yourself
  }
  if (s.phase === 'reentry') return s.escaped || s.y > 75_000 || s.y < 30_000 ? 2 : 1
  if (s.phase === 'splashdown') // quick on the way down, with time to get ready for each key
    return s.chutes === 2 ? (s.chuteAge > 8 && s.y > 60 ? 8 : 1) : s.chutes === 1 && s.chuteAge > 5 && s.y > 2600 ? 3 : 1
  if (s.phase === 'tli') return s.on && s.engines > 1 ? 3 : 1
  if (s.phase === 'braking') return s.on && baseY(s) > 4000 ? 2 : 1
  if (s.phase !== 'descent' || s.on) return 1
  if (s.id === 'ship') return s.y > 4000 ? 2 : 1
  const wake = v.entryBurn ? 66_000 : 30_000
  if (s.vy > 0 || s.y > wake + 20_000) return 10
  return s.y > wake ? 4 : s.y > 12_000 ? 2 : 1 // faster than this, a late correction breaks the booster
}

export function enter(s: State, phase: Phase) {
  s.phase = phase
  s.phaseTime = 0
  if (phase === 'landing' || phase === 'boostback') s.throttle = 1
}

export function fail(s: State, title: string, reason: string) {
  if (s.prop <= 0 && -s.vy > VEHICLES[s.id].limits.sink && s.phase === 'landing') {
    title = 'Out of fuel'
    reason = `The tanks ran dry and it came down at ${(-s.vy).toFixed(0)} m/s.`
  }
  s.on = false
  s.result = { ok: false, title, reason, score: 0, lines: [] }
}

export function succeed(s: State, title: string, reason: string, lines: ScoreLine[]) {
  const score = Math.round((100 * lines.reduce((a, l) => a + l.points, 0)) / lines.length)
  s.result = { ok: true, title, reason, score, lines }
}

export const points = (value: number, perfect: number, worst: number) =>
  clamp((worst - value) / (worst - perfect), 0, 1)

export const tonnes = (kg: number) => `${(kg / 1000).toFixed(kg < 100_000 ? 1 : 0)} t`

/** Near the end of the ascent fuel the engine key separates the stages instead of switching the engines. */
export const canSeparate = (s: State) => s.phase === 'ascent' && s.prop < VEHICLES[s.id].reserve * 1.25

// Staging, in seconds. Falcon shuts down, coasts, is pushed apart and lights the upper stage at a distance.
// Starship stages hot: the booster's centre engines stay lit and the ship lights up while still attached.
const PART = 2
const CLEAR = 2.4 // after parting: the stages are far enough apart for the booster to turn
const FALCON_IGNITION = 4 // after parting
const SHIP_IGNITION = 0.7 // after the booster's outer engines stop

/** How hard the upper stage burns, 0..1. */
export const upperPower = (s: State) =>
  s.id === 'falcon' ? (s.upper ? clamp((s.upper.age - FALCON_IGNITION) / 1.5, 0, 1) : 0)
    : s.upper ? 1 : s.phase === 'staging' ? clamp(s.phaseTime - SHIP_IGNITION, 0, 1) : 0

export function step(s: State, input: Input, dt = DT) {
  if (s.result) return
  const v = VEHICLES[s.id]
  s.phaseTime += dt
  if (s.phase !== 'pad') s.t += dt
  if (s.phase === 'climb' && !s.assisted && input.steer) s.steered = true
  if (pastOrbit(s)) return stepMoon(s, input, dt)
  if (s.id === 'dragon') return stepDragon(s, input, dt)
  if (input.escape && canEscape(s)) return escape(s)
  if (s.broken || (s.phase === 'ascent' && (s.t >= s.failAt || (s.failAt < Infinity && canSeparate(s))))) { // the escape test
    s.broken += dt
    s.on = false
    input = { ...input, engine: false }
    if (s.broken > BREAKUP) return fail(s, 'Too late to escape', `The rocket broke up ${BREAKUP} seconds after its engines failed.`)
  }

  // Engines and staging
  if (input.engine) {
    if (inOrbit(s)) orbitKey(s)
    else if (canSeparate(s)) {
      if (s.id === 'falcon') s.on = false
      s.throttle = v.minThrottle
      s.hold = s.tilt + s.spin * 0.25
      enter(s, 'staging')
    } else if (s.phase !== 'staging' && (s.on || s.prop > 0)) s.on = !s.on
  }
  if (inOrbit(s)) s.engines = v.engines.final
  else if (s.phase === 'climb' || s.phase === 'ascent' || s.phase === 'pad') s.engines = v.engines.ascent
  else if (s.phase === 'staging' && s.id === 'starship') s.engines = v.engines.final
  else if (s.phase === 'boostback') s.engines = v.engines.boostback
  else if (s.phase === 'descent') s.engines = v.engines.entry
  else if (s.phase === 'landing' && s.engines !== v.engines.final)
    s.engines = s.on && speed(s) < 45 && Math.abs(s.tilt) < 0.3 ? v.engines.final : v.engines.landing

  const m = mass(s)
  const g = gravity(s.y)
  const maxThrust = fullThrust(v, s.engines, s.y)
  s.throttle = clamp(s.throttle + (s.phase === 'staging' ? 0 : input.throttle) * 0.55 * dt, v.minThrottle, s.phase === 'climb' ? Math.min(1, (CLIMB_G * m) / maxThrust) : 1)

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
  s.vy += ((thrust * ay - drag * ay - rhoV * sideY * v.lift) / m - g + (s.phase === 'climb' ? s.vx ** 2 / (EARTH + s.y) : 0)) * dt // near orbital speed the Earth curves away below
  if (inOrbit(s)) {
    s.vy = 0
    s.y += (ORBIT_HEIGHT - s.y) * 0.4 * dt // evens out what the climb left
  }
  s.x += s.vx * dt
  s.y += s.vy * dt

  // Attitude
  const q = rhoV * sp
  const air = Math.min(1.5, q / 25_000)
  const sinAlpha = sp > 1 ? (s.vy * ax - s.vx * ay) / sp : 0 // > 0: nose is east of the velocity
  const wind = s.id === 'ship' ? 0 : s.upper ? 0.12 * sinAlpha : 0.04 * sinAlpha // the booster weathervanes, the full stack diverges
  const space = inOrbit(s) || s.phase === 'climb'
  const push = space ? handTurn(s) : authority(s)
  let turn = push
  if (assisted || s.phase === 'staging') { // nobody steers while the stages part
    const rate = space ? turnRate(s) : s.phase === 'boostback' || (s.phase === 'descent' && q < 2000) ? 0.36
      : s.id === 'ship' && s.phase === 'landing' && Math.abs(s.tilt) > 0.35 ? 0.55 : 0.16 // the flip
    let want: number
    const lean = (s.id === 'ship' ? 24 : 14) * deg
    const falling = s.id === 'ship' && !s.on && !space // let go, and the ship turns its belly back to the airflow
    const guard = towerGuard(s)
    if (guard) {
      s.hold = clamp((1.2 * guard * m) / Math.max(thrust, m), 0, 15 * deg)
      want = clamp(1.6 * (s.hold - s.tilt), -0.25, 0.25)
    } else if (gliding(s)) {
      const most = (s.id === 'falcon' ? clamp(height * 0.1, 1.5, 10) : Math.abs(s.vx) > 5 || Math.abs(s.x - v.target.x) > 40 ? 10 : 5) * deg // nearly upright at the end: leaning swings the base about
      s.hold = clamp((0.4 * (input.steer * glideSpeed(s) - s.vx) * m) / Math.max(thrust, m), -most, most)
      want = clamp(1.6 * (s.hold - s.tilt), -0.2, 0.2)
    } else if (input.steer && s.phase !== 'staging' && !(s.phase === 'landing' && s.on && s.tilt * input.steer > lean)
      && !(falling && (s.tilt - bellyFirst(s)) * input.steer > 20 * deg)
      && !(s.phase === 'climb' && (s.tilt - climbTilt(s)) * input.steer > 10 * deg)) {
      want = input.steer * rate
      s.steered = true
      s.hold = s.tilt + (space ? (s.spin * Math.abs(s.spin)) / (1.6 * turn) : s.spin * 0.25)
    } else {
      if (s.phase === 'landing' && s.on) s.hold = 0
      else if (falling) s.hold = bellyFirst(s)
      else if (inOrbit(s)) { // let go near the marker, and it settles there
        const marker = s.phase === 'deorbit' ? Math.sign(s.hold) * 90 * deg : s.phase === 'deploy' ? Math.round(s.hold / (90 * deg)) * 90 * deg : DEPLOY_TILT // with the door open the player may aim it up or down
        if (Math.abs(s.hold - marker) < 45 * deg) s.hold = marker
      } else if (s.phase === 'climb' && s.steered && Math.abs(s.hold - climbTilt(s)) < 45 * deg) s.hold = climbTilt(s) // the same, and it follows the marker from there
      want = clamp(1.6 * (s.hold - s.tilt), -rate, rate)
      if (space) { // thrusters alone are weak: slow down early enough to stop at the angle
        const most = Math.sqrt(1.6 * turn * Math.abs(s.hold - s.tilt))
        want = clamp(want, -most, most)
      }
    }
    if (s.upper && s.vy < 0 && q > 5000) { // a returning booster is kept from leaning until it breaks
      const lean = Math.asin(clamp((0.55 * v.bendLimit) / q, 0, 1))
      const back = Math.atan2(-s.vx, -s.vy)
      s.hold = clamp(s.hold, back - lean, back + lean)
      if (Math.abs(s.tilt + s.spin * 0.6 - back) > lean) want = clamp(1.6 * (clamp(s.tilt, back - lean, back + lean) - s.tilt), -rate, rate)
    }
    turn = clamp((want - s.spin) * 5 - wind * air, -turn, turn)
  } else {
    turn = input.steer * (autoland(s) ? turn : handTurn(s))
  }
  // Thrusters steer in thin air. As the air thickens the flaps or fins take over, and hand back when the rocket is slow.
  const effort = returning(s) ? turn / push : 0
  shareTurn(s, effort)
  s.rcs *= 1 - clamp(q / (s.id === 'ship' ? 3000 : 20_000), 0, 1)
  s.fins = s.id === 'ship' ? 0 : effort * clamp((q - 1500) / 5000, 0, 1)
  s.spin += (turn + wind * air - (returning(s) ? 0.35 : 0.1) * air * s.spin) * dt
  s.tilt += s.spin * dt
  if (s.tilt > Math.PI) { s.tilt -= 2 * Math.PI; s.hold -= 2 * Math.PI }
  if (s.tilt < -Math.PI) { s.tilt += 2 * Math.PI; s.hold += 2 * Math.PI }

  const bend = (q * Math.abs(sinAlpha)) / (s.upper ? v.bendLimit * 1.8 : v.bendLimit)
  // The ship's tiles only cover the belly: the further it turns from the airflow, the more heat gets in.
  const load = s.id === 'ship' ? ((q * sp) / v.loadLimit) * (1 + 5 * (1 + sinAlpha)) : s.upper ? q / v.loadLimit : 0
  s.stress = Math.max(bend, load, s.broken / BREAKUP)
  if (bend > 1) return fail(s, 'Broke apart', 'Flying sideways to the airflow at this speed tore the rocket apart.')
  if (load > 1 && s.id === 'ship')
    return fail(s, 'Burned up', 'Heat got past the tiles. Keep the belly facing the airflow.')
  if (load > 1) return fail(s, 'Broke apart', v.entryBurn
    ? 'It hit thick air too fast. Use the entry burn to slow down first.'
    : 'It hit thick air too fast.')

  s.impactAge += dt
  if (returning(s) && s.phase !== 'climb' && s.impactAge > 0.1) {
    s.impact = inOrbit(s) ? orbitImpact(s.vx) : predictImpact(s)
    s.impactAge = 0
  }
  if (s.upper) moveUpper(s, dt)

  progress(s, v, dt)
  if (s.only && !s.result && legOf(s) !== s.from) finishLeg(s, v)
  if (!s.result) contact(s, v)
}

function moveUpper(s: State, dt: number) {
  const u = s.upper!
  u.age += dt
  const push = s.id === 'falcon' && u.age < 0.5 ? 6 : 8 * upperPower(s) // Falcon's pushers, then the engine
  u.vx += Math.sin(u.tilt) * push * dt
  u.vy += (Math.cos(u.tilt) * push - gravity(u.y)) * dt
  u.x += u.vx * dt
  u.y += u.vy * dt
  u.tilt = Math.min(80 * deg, u.tilt + 0.004 * dt)
}

/** Phase changes. */
function progress(s: State, v: Vehicle, dt: number) {
  const base = baseY(s)
  s.door = clamp(s.door + (s.phase === 'deploy' ? dt : -dt) / 2.5, 0, 1)
  s.sinceRelease += dt
  if (s.phase === 'deploy') {
    if (s.sats === 0 && s.sinceRelease > RELEASE_TIME) enter(s, 'deorbit')
  } else if (s.phase === 'deorbit') {
    const miss = orbitImpact(s.vx) - v.target.x
    if (!s.on && s.power < 0.05 && Math.abs(miss) < DEORBIT_TOLERANCE) {
      s.power = 0
      s.burnMiss = Math.abs(miss)
      if (s.only) return finishLeg(s, v)
      s.t += 40 * 60 // half an orbit of coasting is skipped
      enterAir(s, miss)
    } else if (s.prop <= 0) fail(s, 'Stuck in orbit', 'The fuel ran out before the ship was on its way to the tower.')
  } else if (s.phase === 'climb') {
    if (s.vx >= ORBIT_SPEED) {
      s.orbitError = Math.abs(s.y - ORBIT_HEIGHT)
      if (s.orbitError > 60_000 || Math.abs(s.vy) > 400) return fail(s, 'Wrong orbit', `It reached orbital speed at ${(s.y / 1000).toFixed(0)} km, ${s.vy < 0 ? 'falling' : 'climbing'} at ${Math.abs(s.vy).toFixed(0)} m/s. Follow the tilt marker to level out at 275 km.`)
      if (s.part === 'moon') return meet(s)
      if (s.id === 'upper') return approach(s)
      Object.assign(s, { on: false, vx: ORBIT_SPEED, prop: ORBIT_PROP })
      enter(s, 'orbit')
    } else if (s.prop <= 0) fail(s, 'Too slow for orbit', 'The tanks ran dry before orbital speed. Follow the tilt marker.')
    else if (s.vy < 0 && base < 50_000) fail(s, 'Fell back', 'It dropped back into the air. Keep the engines on and follow the tilt marker.')
  } else if (s.phase === 'ascent') {
    s.pathError += Math.abs(s.tilt - ascentTilt(v, base)) * dt
    if (s.prop < v.reserve * 0.6)
      fail(s, 'No fuel to return', 'The booster kept burning past the separation cue.')
  } else if (s.phase === 'staging' && !s.upper && s.phaseTime > PART) {
    if (speed(s) < 1000 || base < 40_000)
      return fail(s, 'Too slow for orbit', 'The upper stage needs more speed and height. Follow the tilt marker.')
    s.upper = { x: s.x, y: s.y, vx: s.vx, vy: s.vy, tilt: s.tilt, age: 0 }
  } else if (s.phase === 'staging' && s.upper) {
    if (s.upper.age > 1) s.on = false
    const goesOn = s.part !== 'full'
    if (s.upper.age < (s.only ? FALCON_IGNITION + 3 : goesOn && s.id === 'falcon' ? FALCON_IGNITION : CLEAR)) return // an ascent alone ends here, so it shows the ignition too
    if (s.only) return finishLeg(s, v)
    if (goesOn) return climbOn(s)
    s.impact = predictImpact(s)
    enter(s, 'boostback')
  } else if (s.phase === 'boostback') {
    const miss = Math.abs(s.impact - v.target.x)
    if (!s.on && s.power < 0.05 && miss < BOOSTBACK_TOLERANCE) {
      enter(s, 'descent')
    } else if (s.vy < 0 && base < 70_000) {
      if (s.only) fail(s, 'Missed the way home', 'The booster fell back before it was aimed at the landing site.')
      else enter(s, 'descent')
    }
  } else if (s.phase === 'descent' && base < v.landingAltitude) enter(s, 'landing')
}

/** Satellites released into the right orbit. */
export const inPlace = (s: State) => SATS - s.sats - s.lost - s.burned - s.gone
const satelliteLine = (s: State): ScoreLine =>
  ({ label: 'Satellites in orbit', value: `${inPlace(s)} of ${SATS}`, points: inPlace(s) / SATS })
export const orbitLine = (s: State): ScoreLine =>
  ({ label: 'Orbit height', value: `${(s.orbitError / 1000).toFixed(1)} km off`, points: points(s.orbitError, 3_000, 60_000) })
export const burnLine = (s: State): ScoreLine =>
  ({ label: 'Deorbit burn', value: `${(s.burnMiss / 1000).toFixed(1)} km off`, points: points(s.burnMiss, 2_000, DEORBIT_TOLERANCE) })

/** The score of a flight that was one leg only. A landing is scored at touchdown instead. */
function finishLeg(s: State, v: Vehicle) {
  const miss = Math.abs(s.impact - v.target.x)
  const aim = (perfect: number, worst: number): ScoreLine =>
    ({ label: 'Predicted miss', value: miss < 1000 ? `${miss.toFixed(0)} m` : `${(miss / 1000).toFixed(1)} km`, points: points(miss, perfect, worst) })
  if (s.from === 'ascent') {
    const error = s.pathError / s.t / deg
    succeed(s, 'Stage separation', 'The upper stage is on its way to orbit.', [
      { label: 'Path error', value: `${error.toFixed(1)}°`, points: points(error, 1, 12) },
      { label: 'Fuel left to return', value: tonnes(s.prop), points: points(-s.prop / v.reserve, -0.97, -0.6) },
    ])
  } else if (s.from === 'boostback') {
    succeed(s, 'On course for home', 'The booster is falling back toward the landing site.', [
      aim(700, BOOSTBACK_TOLERANCE),
      { label: 'Fuel left', value: tonnes(s.prop), points: points(-s.prop / v.reserve, -0.38, -0.1) },
    ])
  } else if (s.from === 'climb') {
    const rise = Math.abs(s.vy)
    succeed(s, 'In orbit', s.part === 'moon' ? 'The tanker is close by.' : s.id === 'dragon' ? 'The space station is ahead.' : 'Starship is ready to release its satellites.', [
      orbitLine(s),
      { label: 'Climbing or falling', value: `${rise.toFixed(0)} m/s`, points: points(rise, 20, 400) },
    ])
  } else if (s.from === 'satellites') {
    const time = s.t - ORBIT_START
    succeed(s, 'Satellites released', inPlace(s) ? 'Those in orbit open their solar arrays and climb by themselves.' : 'None of them stayed in orbit.', [
      satelliteLine(s),
      { label: 'Time', value: `${time.toFixed(0)} s`, points: points(time, 75, 195) },
    ])
  } else if (s.from === 'deorbit') succeed(s, 'On the way home', 'Starship will meet the air half an orbit from here.', [burnLine(s)])
  else if (s.from === 'entry') succeed(s, 'Through the heat', 'The worst of the re-entry is over.', [aim(300, 6_000)])
  else succeed(s, 'Ready to land', 'The next step is the landing burn.', [aim(60, 1_500)])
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
    const flown = (leg: Leg) => LEGS[s.part].indexOf(leg) >= LEGS[s.part].indexOf(s.from)
    const goodFuel = s.id === 'ship' ? 15_000 : tower ? 70_000 : 5_000
    s.on = false
    s.power = 0
    succeed(s, tower ? 'Caught by the tower' : 'Landed', `${v.name.split(' +')[0]} is home.`, [
      { label: 'Vertical speed', value: `${sink.toFixed(1)} m/s`, points: points(sink, 1.5, limits.sink * 1.4) },
      { label: 'Tilt', value: `${tilt.toFixed(1)}°`, points: points(tilt, 0.5, (limits.tilt / deg) * 1.4) },
      { label: 'Distance from centre', value: `${miss.toFixed(1)} m`, points: points(miss, limits.miss * 0.1, limits.miss * 1.3) },
      { label: 'Fuel left', value: tonnes(s.prop), points: points(-s.prop, -goodFuel, 0) },
      ...(flown('climb') ? [orbitLine(s)] : []),
      ...(flown('satellites') ? [satelliteLine(s)] : []),
      ...(flown('deorbit') ? [burnLine(s)] : []),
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
