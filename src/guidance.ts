// What a good pilot would do now. The HUD shows it as cues, the tests fly by it,
// and the start point of each single part is a flight flown by it.
import { flyDragon, guideDragon } from './dragon.ts'
import { closing, dockInput, fromDepot, guideMoon, onDepot, portOf } from './moon.ts'
import { deg, VEHICLES, type VehicleId } from './vehicles.ts'
import {
  airDensity, ascentTilt, autoland, brakeThrottle, glideSpeed, gliding, authority, baseX, baseY, bellyFirst, BOOSTBACK_TOLERANCE, canSeparate, DT, dynamicPressure, fullThrust, gravity, handTurn, mass,
  DEORBIT_REACH, DEORBIT_TOLERANCE, aimOf, climbTilt, DEPLOY_TILT, inOrbit, inSpace, LEGS, legOf, linedUp, onEntry, onOrbit, onPad, quiet, satReady, pastOrbit, SAFE_SPIN, speed, step, turnRate, type Input, type Part, type State,
} from './sim.ts'

export interface Guide {
  tilt: number
  throttle: number
  engine: boolean // engines should be running
  lined: boolean // over the arms and still enough to come down
  cue: string
  urgent: boolean // the cue asks for a key press now
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

const FLIP_HEIGHT = 850 // metres above the arms where the ship lights its engines and swings upright
const AUTO_FLIP_HEIGHT = 610 // the autopilot does it later: it needs no time to hover
const NARROW = 1.2 // how early the autopilot lines up with the arms
const TOUCH = 1.8 // m/s the autopilot has left when it reaches the arms

export function guide(s: State): Guide {
  const v = VEHICLES[s.id]
  const g: Guide = { tilt: 0, throttle: 1, engine: s.on, lined: false, cue: '', urgent: false }
  const press = (engine: boolean, cue: string) => {
    g.engine = engine
    g.cue = cue
    g.urgent = engine !== s.on
  }
  const base = baseY(s)
  const m = mass(s)
  const q = dynamicPressure(s)

  if (pastOrbit(s)) return guideMoon(s, g)
  if (s.id === 'dragon') return guideDragon(s, g)
  if (s.broken) {
    g.tilt = s.tilt
    g.cue = 'Engines failed! Press E to get away'
    g.urgent = true
    return g
  }
  if (s.phase === 'pad') {
    press(true, s.on ? 'Engines starting' : 'Press Space to launch')
    return g
  }
  if (s.phase === 'ascent') {
    g.tilt = ascentTilt(v, base)
    g.cue = 'Tilt right to follow the marker'
    if (canSeparate(s) && (!s.on || s.prop <= v.reserve)) press(!s.on, 'Press Space to separate') // one press separates, engines on or off
    else if (!s.on) press(true, 'Press Space to restart the engines')
    return g
  }
  if (s.phase === 'staging') {
    g.tilt = s.tilt
    g.engine = false
    g.cue = 'Separating'
    return g
  }

  if (s.phase === 'climb') {
    g.tilt = climbTilt(s)
    if (!s.on) press(true, 'Press Space to restart the engines')
    else g.cue = s.vx > 6500 ? 'Nearly at orbital speed' : 'Follow the marker to orbit'
    return g
  }
  if (s.phase === 'orbit') {
    g.tilt = DEPLOY_TILT
    if (linedUp(s)) press(true, 'Press Space to open the door')
    else g.cue = 'Turn to the marker'
    return g
  }
  if (s.phase === 'deploy') {
    g.tilt = DEPLOY_TILT
    if (s.sats === 0) g.cue = 'All satellites are out'
    else if (s.door < 1) g.cue = 'Opening the door'
    else if (Math.abs(s.spin) > SAFE_SPIN * 0.8) g.cue = 'Stop the turn first'
    else if (satReady(s)) press(true, aimOf(s) === 'earth' ? 'Press Space: it will fall and burn up' : aimOf(s) === 'space' ? 'Press Space: it will leave the Earth' : 'Press Space to release a satellite')
    else g.cue = 'Next one coming. Turn to aim up or down'
    return g
  }

  const over = s.impact - v.target.x // > 0: will land too far east
  if (s.phase === 'boostback') {
    const side = Math.sign(over) || 1 // -1 after overshooting: burn back the other way
    const left = over * side
    g.tilt = -80 * deg * side
    g.throttle = left < 45_000 ? v.minThrottle : 1
    const accel = (fullThrust(v, s.engines, s.y) * s.power) / m
    const lead = accel * 300 * 0.25 // metres the prediction still moves while the engines spool down
    if (s.on) {
      if (left < lead + 200 || Math.abs(s.tilt - g.tilt) > 90 * deg) press(false, 'Press Space to cut engines')
      else g.cue = left < 45_000 ? 'Throttle down, get ready to cut' : 'Burn until the landing point reaches home'
    } else if (left < BOOSTBACK_TOLERANCE * 0.8) g.cue = 'On course for home'
    else if (Math.abs(s.tilt - g.tilt) < 20 * deg) press(true, 'Press Space for the boostback burn')
    else g.cue = side > 0 ? 'Tilt left to point back home' : 'Tilt right to point back home'
    return g
  }

  if (s.phase === 'deorbit') { // like the boostback, but braking out of orbit
    const side = Math.sign(over) || 1
    const left = over * side
    g.tilt = -90 * deg * side
    g.throttle = left < 80_000 ? v.minThrottle : 1
    const lead = ((fullThrust(v, s.engines, s.y) * s.power) / m) * DEORBIT_REACH * 0.22 // the engine takes a moment to die down
    if (s.on) {
      if (left < lead + 500 || Math.abs(s.tilt - g.tilt) > 90 * deg) press(false, 'Press Space to cut the engine')
      else g.cue = left < 80_000 ? 'Throttle down, get ready to cut' : 'Brake until the landing point reaches the tower'
    } else if (left < DEORBIT_TOLERANCE) g.cue = 'On course for home'
    else if (Math.abs(s.tilt - g.tilt) < 10 * deg && s.door === 0) press(true, 'Press Space for the deorbit burn')
    else g.cue = 'Turn the engines forward'
    return g
  }

  // Falling back: engines first, leaning a little to steer.
  const belly = s.id === 'ship' && !s.on // the ship falls sideways until its engines light
  const retro = belly ? bellyFirst(s) : s.vy < -1 ? Math.atan2(-s.vx, -s.vy) : 0
  const force = fullThrust(v, s.engines, s.y) * s.power + (belly ? q : -q) * (v.lift - v.dragDown) // sideways push per radian of tilt; negative when the air wins
  const lean = (ax: number, limit: number) =>
    Math.abs(force) < 0.12 * m * 9.81 ? 0 : clamp((m * ax) / force, -limit, limit)

  const bend = Math.asin(clamp((v.bendLimit * 0.7) / Math.max(q, 1), 0, 1))
  const safe = (tilt: number) => clamp(tilt, retro - bend, retro + bend)

  if (s.phase === 'descent' || !s.on) {
    const fall = Math.max(4, (base - v.target.y) / Math.max(50, -s.vy))
    if (s.vy < 0 && base < 75_000) {
      const aim = s.id === 'starship' ? 60 : 0 // stay east of the tower until the engines are steering
      g.tilt = safe(retro + lean(((belly ? -8 : -3) * (over - aim)) / fall ** 2, (belly ? 20 : 12) * deg))
    }
    g.cue = belly && base > 25_000 ? 'Keep the belly to the airflow' : base > 75_000 ? 'Coasting. Point the engines down' : 'Lean to move the landing point home'
  }
  if (s.phase === 'descent') {
    if (v.entryBurn && s.vy < 0) {
      if (s.on) {
        if (speed(s) < v.entryBurn.endSpeed) press(false, 'Press Space to end the entry burn')
        else g.cue = 'Entry burn: keep slowing down'
      } else if (base < v.entryBurn.start && base > 40_000 && speed(s) > v.entryBurn.endSpeed + 120)
        press(true, 'Press Space for the entry burn')
    }
    return g
  }

  // Landing burn
  const grav = gravity(s.y)
  const tower = s.id !== 'falcon'
  const height = Math.max(0.1, base - v.target.y)
  const sink = -s.vy
  const main = fullThrust(v, v.engines.landing, s.y) / m
  const last = fullThrust(v, v.engines.final, s.y) / m
  const slowing = 0.85 * last - grav // the autopilot's steady braking on its last engines, with some thrust to spare
  const handover = (45 ** 2 - TOUCH ** 2) / (2 * slowing) // the height where it goes down to them
  if (!s.on) {
    const stop = belly ? (s.auto ? AUTO_FLIP_HEIGHT : FLIP_HEIGHT)
      : tower && s.auto ? burnHeight(s, sink, 45, main * 0.58) + handover
      : tower
      ? burnHeight(s, sink, 45, main * 0.6) + burnHeight(s, Math.min(sink, 45), 0, last * 0.75) + 60
      : burnHeight(s, sink, 0, main * 0.8)
    if (sink > 0 && height < stop + sink * 0.4) press(true, belly ? 'Press Space to flip upright' : 'Press Space for the landing burn')
    else if (height < stop + sink * 3.5) g.cue = belly ? 'Get ready to flip' : 'Get ready for the landing burn'
    return g
  }

  const dx = baseX(s) - v.target.x
  const max = fullThrust(v, s.engines, s.y) / m
  if (!tower) {
    g.throttle = brakeThrottle(s)
    const left = clamp((2 * height) / Math.max(sink, 2), 1.5, 30)
    g.tilt = safe(lean((-6 * dx) / left ** 2 - (4 * s.vx) / left, clamp(height * 0.06, 1.2, 12) * deg))
    g.cue = sink < 0 ? 'Climbing! Press Space to cut' : 'Reach zero speed at the pad'
    if (s.vy > 0.5) press(false, 'Climbing! Press Space to cut')
    return g
  }
  if (autoland(s)) {
    // One steady braking curve down to the arms, drifting in from the east so the tower is never in the way
    const braking = s.engines === v.engines.landing
    const flipping = braking && s.id === 'ship'
    const [end, far] = braking ? [43, Math.max(10, height - handover)] : [TOUCH, height]
    const push = (q * (v.lift - v.dragDown) * retro) / m // the air already slows the drift
    // Sideways it follows a curve that narrows onto the arms with height, x ~ height^NARROW
    const off = s.x - v.target.x - (s.id === 'ship' ? 0 : clamp((height - 60) * 0.12, 0, 12)), high = Math.max(height, 12) // stays a little east until past the tower top
    const drift = (-NARROW * off * sink) / high
    const ax = flipping ? (-6 * off) / 8 ** 2 - (4 * s.vx) / 8 // stops the push of the flip
      : (drift - s.vx) / 1.2 + (NARROW * (NARROW - 0.5) * off * sink ** 2) / high ** 2
    const air = (0.5 * airDensity(s.y) * sink * Math.abs(sink) * v.dragDown) / m / (braking ? 2 : 1) // fades as it slows
    const brake = braking ? (sink ** 2 - end ** 2) / (2 * far)
      : slowing + 2 * (sink - Math.sqrt(TOUCH ** 2 + 2 * slowing * height))
    g.throttle = flipping ? v.minThrottle : clamp((brake + grav - air) / (max * Math.max(0.5, Math.cos(s.tilt))), v.minThrottle, 1)
    g.tilt = safe(lean(ax - push, (braking ? (s.id === 'ship' ? 24 : 16) : clamp(height * 0.2, 1, 12)) * deg))
    g.cue = Math.abs(s.tilt) > 0.6 ? 'Flipping upright' : braking ? 'Slowing down for the tower' : 'Straight down into the arms'
    return g
  }
  if (s.engines === v.engines.landing) {
    g.throttle = brakeThrottle(s)
    const left = clamp((2 * (height - 100)) / (sink + 40), 3, 30)
    g.tilt = safe(lean((-6 * (dx - 45)) / left ** 2 - (4 * s.vx) / left, (s.id === 'ship' ? 24 : 14) * deg)) // the hover covers the last 45 m
    g.cue = Math.abs(s.tilt) > 0.6 ? 'Flip upright' : 'Slow down for the tower'
    return g
  }
  const lined = Math.abs(s.assisted ? s.x - v.target.x : dx) < (s.assisted ? 4 : 2.5) && Math.abs(s.vx) < 1
  g.lined = lined
  const rise = -clamp((height - (lined ? 0 : 22)) * 0.22, lined ? 2.2 : -3, 30)
  g.throttle = clamp((grav + 1.3 * (rise - s.vy)) / max, v.minThrottle, 1)
  g.tilt = lean(-0.06 * dx - 0.5 * s.vx, (s.id === 'ship' ? 12 : 7) * deg)
  g.cue = !s.assisted ? (lined ? 'Lined up. Ease down onto the arms' : 'Hover and line up with the arms')
    : lined ? 'Lined up. Hold S to lower onto the arms'
    : Math.abs(s.x - v.target.x) < 6 ? 'Let go of A and D to stop'
    : dx > 0 ? 'Hold A to move left to the arms' : 'Hold D to move right to the arms'
  return g
}

/** Height lost while slowing from one sink rate to another, with the air helping. */
function burnHeight(s: State, from: number, to: number, accel: number): number {
  const air = (0.5 * airDensity(s.y * 0.5) * VEHICLES[s.id].dragDown) / mass(s)
  let height = 0
  for (let v = from; v > to; v -= (accel + air * v * v - 9.81) * 0.05) height += v * 0.05
  return height
}

/** Closes in on the tanker or the station: in line with its port first, then slower and slower. */
function toDepot(s: State): Input {
  const { gap, off } = fromDepot(s), { toward, beside } = closing(s), port = portOf(s)
  const want = Math.abs(off) > port.wide * 0.5 && gap < 40 ? 0 : clamp(gap * 0.08, port.speed * 0.4375, 5), side = clamp(-0.15 * off, -1.5, 1.5)
  const key = (short: number, dead: number) => (Math.abs(short) > dead ? Math.sign(short) : 0)
  return { ...dockInput(s, key(want - toward, 0.05), Math.abs(off) > 0.2 || Math.abs(beside) > 0.1 ? key(side - beside, 0.05) : 0), engine: false }
}

/** Turns the guide into the same key presses a player has. */
export function pilot(s: State): Input {
  const g = guide(s)
  if (s.phase === 'refuel' || s.phase === 'docking') return toDepot(s)
  if (s.broken && s.id === 'falcon') return { steer: 0, throttle: 0, engine: false, escape: true }
  if (s.id === 'dragon' && s.phase !== 'retro') return flyDragon(s, g)
  const error = Math.atan2(Math.sin(g.tilt - s.tilt), Math.cos(g.tilt - s.tilt))
  if (autoland(s)) { // smooth part presses, not full ones
    const rate = Math.abs(error) > 0.35 ? 0.55 : 0.25
    return {
      steer: clamp(((clamp(1.6 * error, -rate, rate) - s.spin) * 5) / authority(s), -1, 1),
      throttle: clamp((g.throttle - s.throttle) / 0.02, -1, 1),
      engine: g.engine !== s.on,
    }
  }
  const brake = s.assisted && !inOrbit(s) && !pastOrbit(s) && s.phase !== 'retro' ? s.spin * 0.25 : (s.spin * Math.abs(s.spin)) / (2 * handTurn(s)) + s.spin * 0.12
  const off = error - brake
  const throttle = s.assisted && (s.phase === 'braking' || s.phase === 'touchdown') ? 0 // it sets its own
    : s.auto && s.id === 'ship' && !s.on ? -1 // so the flip starts gently
    : s.hovering
    ? (g.lined ? -1 : 0) // the hover hold does the rest
    : Math.abs(g.throttle - s.throttle) > 0.025 ? Math.sign(g.throttle - s.throttle) : 0
  let steer = Math.abs(off) > 0.5 * deg ? Math.sign(off) : 0
  if (inSpace(s) && s.spin * steer > turnRate(s)) steer = 0 // fast enough: coast
  if (gliding(s)) {
    const drift = clamp(-0.2 * (s.x - VEHICLES[s.id].target.x), -glideSpeed(s), glideSpeed(s)) // the centre: leaning swings the base about
    steer = Math.abs(drift) > 0.6 && s.vx * Math.sign(drift) < Math.abs(drift) ? Math.sign(drift) : 0
  }
  const aside = s.phase === 'deploy' && aimOf(s) !== 'orbit' // a player aimed the door elsewhere: turn back before the next release
  return { steer, throttle, engine: g.engine !== s.on && !aside }
}

/** Flies the pilot until `until` is true or the flight ends. Decides 30 times a second, like a quick player. */
export function fly(s: State, until: (s: State) => boolean = () => false, maxTime = 1500): State {
  let input = pilot(s)
  for (let i = 0; !s.result && !until(s) && i < maxTime / DT; i++) {
    if (i % 4 === 0) input = pilot(s)
    step(s, input)
    input.engine = input.escape = false
  }
  return s
}

/** Cuts a quiet stretch out of a short flight once the ship is steady on the marker: the pilot flies on from there. Returns the seconds cut. */
export function skipQuiet(s: State): number {
  if (s.skipped === s.phase || !quiet(s) || (s.phase === 'climb' && !s.steered)) return 0
  const g = guide(s)
  const off = Math.atan2(Math.sin(g.tilt - s.tilt), Math.cos(g.tilt - s.tilt))
  if (!s.chutes && (g.urgent || Math.abs(off) > 5 * deg || Math.abs(s.spin) > 0.03)) return 0
  s.skipped = s.phase // one try: a flight that can't be saved is flown to its end
  const next = fly(structuredClone(s), (n) => n.phase !== s.phase || !quiet(n))
  const time = next.t - s.t
  if (next.result || next.phase !== s.phase || time < 10) return 0
  Object.assign(s, next, { resumed: next.t })
  return time
}

const starts = new Map<string, State>()

/** The state a leg of a mission begins with, taken from a flight the pilot flew up to there. */
export function startOf(id: VehicleId, part: Part, assisted: boolean, from = LEGS[part][0], only = false): State {
  const key = `${id}-${part}-${from}`
  if (!starts.has(key)) starts.set(key,
    from === 'ascent' ? onPad(id, part, true)
    : from === 'satellites' ? onOrbit(true)
    : from === 'entry' ? onEntry(true)
    : from === 'refuel' ? onDepot(true)
    : fly(startOf(id, part, true, LEGS[part][LEGS[part].indexOf(from) - 1]), (s) => legOf(s) === from && (
      from === 'descent' ? s.vy < 0 && s.y < 80_000
      : from === 'landing' && s.id !== 'ship' ? baseY(s) < VEHICLES[id].landingAltitude - 1000
      : true)))
  return { ...structuredClone(starts.get(key)!), part, assisted, from, only }
}
