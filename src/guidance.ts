// What a good pilot would do now. The HUD shows it as cues, the tests fly by it,
// and the start point of each single part is a flight flown by it.
import { deg, VEHICLES, type VehicleId } from './vehicles.ts'
import {
  airDensity, ascentTilt, brakeThrottle, glideSpeed, gliding, authority, baseX, baseY, bellyFirst, BOOSTBACK_TOLERANCE, DT, dynamicPressure, fullThrust, gravity, mass,
  onEntry, onPad, speed, step, type Input, type Part, type State,
} from './sim.ts'

export interface Guide {
  tilt: number
  throttle: number
  engine: boolean // engines should be running
  sink: number // wanted vertical speed for the hover, m/s
  cue: string
  urgent: boolean // the cue asks for a key press now
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

const FLIP_HEIGHT = 850 // metres above the arms where the ship lights its engines and swings upright

export function guide(s: State): Guide {
  const v = VEHICLES[s.id]
  const g: Guide = { tilt: 0, throttle: 1, engine: s.on, sink: 0, cue: '', urgent: false }
  const press = (engine: boolean, cue: string) => {
    g.engine = engine
    g.cue = cue
    g.urgent = engine !== s.on
  }
  const base = baseY(s)
  const m = mass(s)
  const q = dynamicPressure(s)

  if (s.phase === 'pad') {
    press(true, s.on ? 'Engines starting' : 'Press Space to launch')
    return g
  }
  if (s.phase === 'ascent') {
    g.tilt = ascentTilt(v, base)
    g.cue = 'Tilt right to follow the marker'
    if (s.prop <= v.reserve) press(false, 'Press Space to separate')
    return g
  }
  if (s.phase === 'staging') {
    g.tilt = s.tilt
    g.engine = false
    g.cue = 'Separating'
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
  if (!s.on) {
    const last = fullThrust(v, v.engines.final, s.y) / m
    const stop = belly ? FLIP_HEIGHT : tower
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
  if (s.engines === v.engines.landing) {
    g.throttle = brakeThrottle(s)
    const left = clamp((2 * (height - 100)) / (sink + 40), 3, 30)
    g.tilt = safe(lean((-6 * (dx - 30)) / left ** 2 - (4 * s.vx) / left, (s.id === 'ship' ? 24 : 14) * deg)) // the hover covers the last 30 m
    g.cue = Math.abs(s.tilt) > 0.6 ? 'Flip upright' : 'Slow down for the tower'
    return g
  }
  const lined = Math.abs(s.assisted ? s.x - v.target.x : dx) < (s.assisted ? 4 : 2.5) && Math.abs(s.vx) < 1
  g.sink = -clamp((height - (lined ? 0 : 22)) * 0.22, lined ? 2.2 : -3, 30)
  g.throttle = clamp((grav + 1.3 * (g.sink - s.vy)) / max, v.minThrottle, 1)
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

/** Turns the guide into the same key presses a player has. */
export function pilot(s: State): Input {
  const g = guide(s)
  const error = Math.atan2(Math.sin(g.tilt - s.tilt), Math.cos(g.tilt - s.tilt))
  const brake = s.assisted ? s.spin * 0.25 : (s.spin * Math.abs(s.spin)) / (2 * Math.min(0.2, authority(s))) + s.spin * 0.12
  const off = error - brake
  const throttle = s.hovering
    ? (Math.abs(g.sink - s.vy) < 0.4 && Math.abs(g.sink) < 1 ? 0 : g.sink < s.vy - 0.2 ? -1 : g.sink > 1 ? 1 : 0)
    : Math.abs(g.throttle - s.throttle) > 0.025 ? Math.sign(g.throttle - s.throttle) : 0
  let steer = Math.abs(off) > 0.5 * deg ? Math.sign(off) : 0
  if (gliding(s)) {
    const drift = clamp(-0.2 * (s.x - VEHICLES[s.id].target.x), -glideSpeed(s), glideSpeed(s)) // the centre: leaning swings the base about
    steer = Math.abs(drift) > 0.6 && s.vx * Math.sign(drift) < Math.abs(drift) ? Math.sign(drift) : 0
  }
  return { steer, throttle, engine: g.engine !== s.on }
}

/** Flies the pilot until `until` is true or the flight ends. Decides 30 times a second, like a quick player. */
export function fly(s: State, until: (s: State) => boolean = () => false, maxTime = 1500): State {
  let input = pilot(s)
  for (let i = 0; !s.result && !until(s) && i < maxTime / DT; i++) {
    if (i % 4 === 0) input = pilot(s)
    step(s, input)
    input.engine = false
  }
  return s
}

const starts = new Map<string, State>()

/** The state a part begins with, taken from a flight the pilot flew from the pad. */
export function startOf(id: VehicleId, part: Part, assisted: boolean): State {
  if (part === 'return') return onEntry(assisted)
  if (part === 'full' || part === 'ascent') return onPad(id, part, assisted)
  const key = `${id}-${part}`
  if (!starts.has(key)) {
    const v = VEHICLES[id]
    const from = part === 'boostback' ? onPad(id, 'full', true) : startOf(id, part === 'final' ? 'descent' : 'boostback', true)
    from.part = 'full'
    starts.set(key, fly(from, (s) =>
      part === 'boostback' ? s.phase === 'boostback'
      : part === 'descent' ? s.phase === 'descent' && s.vy < 0 && s.y < 80_000
      : s.phase === 'landing' && baseY(s) < v.landingAltitude - 1000))
  }
  return { ...structuredClone(starts.get(key)!), part, assisted }
}
