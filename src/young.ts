// The kids' rides for ages 8 and up: press in the green, steer the last part, and it can go wrong.
// The autopilot still flies everything else, throttle included.
import { pilot } from './guidance.ts'
import { hurry, idle, Ride, type Moment, type RideName, type Word } from './kids.ts'
import { closing, fromDepot, onSmall, portOf } from './moon.ts'
import { aimOf, baseX, baseY, gliding, glideSpeed, missLimit, returning, SAFE_SPIN, satReady, speed, type Input, type State } from './sim.ts'
import { deg, VEHICLES } from './vehicles.ts'

export const GREEN = [0.25, 0.45] // the share of the time left while a press is well timed
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const AIM_SPEED = 5 // m/s
const SOFT = 1 // m/s of sideways drift
const SIDEWAYS = 90 * deg // where the ship points before each satellite

const timed = (say: Word, key: Word, icon: string, when: Moment['when']): Moment => ({ say, key, icon, when })
const send: Moment = { say: 'aim', key: 'sendKey', icon: 'satellite', untimed: true, when: (s, engine) => engine && Math.abs(s.tilt) > 0.9 * SIDEWAYS }

/** offset: how far to the side the steering starts. close: how near the middle earns the star, and the green part of the bar. Metres, or radians for the ship's turn. */
interface Plan { moments: Moment[]; steer: Word; offset: number; close: number; tip: Word; cheer: Word; rows: [Word, Word, Word]; fact: Word }
export const PLANS: Record<RideName, Plan> = {
  land: {
    moments: [
      { say: 'ready', key: 'goKey', icon: 'launch', untimed: true, when: (s) => s.phase === 'pad' },
      timed('splitGreen', 'splitKey', 'split', (s, engine) => engine && s.phase === 'ascent'),
      timed('turnGreen', 'turnKey', 'turn', (s) => s.phase === 'boostback'),
      timed('brakeGreen', 'brakeKey', 'land', (s, engine) => engine && s.phase === 'landing'),
    ],
    steer: 'toPad', offset: 32, close: 8, tip: 'tipPad', cheer: 'greatLanding', rows: ['goodTiming', 'middle', 'softLanding'], fact: 'landFact',
  },
  tower: {
    moments: [timed('brakeGreen', 'brakeKey', 'land', (_, engine) => engine)],
    steer: 'toArms', offset: 30, close: 4, tip: 'tipArms', cheer: 'greatCatch', rows: ['goodTiming', 'middle', 'softCatch'], fact: 'towerFact',
  },
  satellites: {
    moments: [send, send, send],
    steer: 'aim', offset: SIDEWAYS, close: 25 * deg, tip: 'tipAim', cheer: 'allSent', rows: ['sat1', 'sat2', 'sat3'], fact: 'satellitesFact',
  },
  dragon: {
    moments: [
      timed('openGreen', 'openKey', 'parachute', (s, engine) => engine && s.phase === 'splashdown'),
      timed('openGreen', 'openKey', 'parachute', (s, engine) => engine && s.chutes === 1),
    ],
    steer: 'toDoor', offset: 9, close: 0.4, tip: 'tipDoor', cheer: 'splash', rows: ['neatDocking', 'smallChutes', 'bigChutes'], fact: 'dragonFact',
  },
  moon: {
    moments: [timed('brakeGreen', 'brakeKey', 'land', (s) => s.engines === 0)],
    steer: 'toSpot', offset: 60, close: 12, tip: 'tipSpot', cheer: 'onMoon', rows: ['goodTiming', 'middle', 'softLanding'], fact: 'moonFact',
  },
}

export class YoungRide extends Ride {
  hand = 0 // the arrow that is held: -1 left or down, 1 right or up
  missed: Word | null = null // the tip, after a miss
  marks = [false, false, false]
  readonly plan: Plan
  private name: RideName
  private side: number // the side the steering starts on
  private green = 0 // presses in the green
  private reply: Word | null = null // to the last press
  private drift = 0 // just before touchdown
  private off = 0
  private beside: number // metres beside the target that the autopilot flies to
  private since = 0 // seconds of steering
  private saved: { state: State; at: number; open: boolean; side: number; beside: number; marks: boolean[] } | null = null

  constructor(name: RideName, side = Math.random() < 0.5 ? -1 : 1) {
    super(name)
    this.name = name
    this.plan = PLANS[name]
    this.moments = this.plan.moments
    this.stars = 0
    this.side = name === 'tower' ? 1 : side // the tower itself stands on the other side
    this.beside = this.side * this.plan.offset
    if (name === 'moon') this.state.x += side * this.plan.offset - 13 // left alone, it lands 13 m past the middle
    if (name === 'dragon' && side < 0) this.state.depot!.y += 2 * fromDepot(this.state).off // the station above or below
  }

  /** The child has the controls. */
  get steering(): boolean {
    const s = this.state
    if (s.result || this.missed) return false
    switch (this.name) {
      case 'land': return s.phase === 'landing' && s.on && !this.open
      case 'tower': return s.on && s.engines === VEHICLES.starship.engines.final
      case 'satellites': return this.open
      case 'dragon': return s.phase === 'docking' && !s.docked
      case 'moon': return onSmall(s) && this.at > 0
    }
  }
  /** Docking is up and down. The rest is left and right. */
  get upright() { return this.name === 'dragon' }

  /** Where the ship is from the middle: -1 to 1, and how wide the green part is. */
  get aim() {
    const { offset, close } = this.plan, off = this.error(), half = Math.min(offset / 2, 3 * close)
    const place = (d: number) => d / (Math.abs(d) + half) // squeezed at the ends, so it always moves, however far away
    return { at: place(off), green: place(close), good: Math.abs(off) <= close }
  }
  private error() {
    const s = this.state
    if (this.name === 'satellites') return s.tilt
    if (this.name === 'dragon') return s.depot ? fromDepot(s).off : 0
    const falling = this.name === 'land' && !s.result
    if (falling && !gliding(s)) return this.beside
    const lead = falling ? (0.9 * this.up) / Math.max(1, -s.vy) : 0 // it comes down fast, so show where it is heading
    return baseX(s) + lead * s.vx - VEHICLES[s.id].target.x
  }
  private get up() { return baseY(this.state) - VEHICLES[this.state.id].target.y }
  /** The satellite can go: it is loaded, and the ship has stopped turning. */
  get still() { return satReady(this.state) && Math.abs(this.state.spin) < SAFE_SPIN }
  /** The press would count as a good one right now. */
  get now() { return this.open && (this.timed ? this.left >= GREEN[0] && this.left <= GREEN[1] : this.name !== 'satellites' || this.aim.good && this.still) }

  /** Metres to go, and m/s. */
  get readout() {
    const s = this.state
    return s.depot ? { far: Math.max(0, fromDepot(s).gap), fast: Math.abs(closing(s).toward) } : { far: Math.max(0, this.up), fast: speed(s) }
  }

  get say(): Word {
    if (this.missed) return 'soClose'
    if (this.done) return this.plan.cheer
    if (this.open) return this.moments[this.at].say
    if (this.steering) return this.plan.steer
    if (this.reply) return this.reply
    if (this.name === 'dragon') return this.state.phase === 'docking' ? 'hello' : this.state.chutes === 2 ? 'floating' : 'openGreen'
    return this.name === 'satellites' ? 'loading' : this.at ? 'flying' : this.moments[0].say
  }

  press(): boolean {
    if (!this.open) return false
    if (this.name === 'satellites') {
      this.save()
      if (!this.still) return false // sent while turning, it would hit the door
      const good = aimOf(this.state) === 'orbit'
      this.marks[this.at] = good
      this.reply = good ? 'onTarget' : 'offTarget'
      this.side *= -1
    } else if (this.timed) {
      const good = this.now
      if (good) this.green++
      if (this.name === 'dragon') this.marks[this.at + 1] = good
      this.reply = good ? 'perfect' : this.left > GREEN[1] ? 'early' : 'late'
    }
    this.next(false)
    this.count()
    return true
  }

  protected next(helped: boolean) {
    super.next(helped)
    if (helped) this.reply = 'late'
  }

  private count() {
    if (this.name !== 'dragon' && this.name !== 'satellites') this.marks[0] = this.green >= Math.ceil(this.moments.filter((m) => !m.untimed).length / 2)
    this.stars = this.marks.filter(Boolean).length
  }

  private save() { this.saved ??= structuredClone({ state: this.state, at: this.at, open: this.open, side: this.side, beside: this.beside, marks: this.marks }) }

  /** Back to where the steering began. */
  retry() {
    const { state, at, open, side, beside, marks } = this.saved!
    Object.assign(this, { state: structuredClone(state), at, open, side, beside, since: 0, marks: [...marks], missed: null, reply: null, hand: 0, left: 1 })
    this.count()
  }

  protected get wait() { return 4 }

  protected pace(s: State) {
    if (this.steering) return this.name === 'dragon' ? (fromDepot(s).gap > 30 ? 4 : 2.5) : this.name === 'land' ? (gliding(s) ? 0.7 : 2) : this.name === 'moon' ? 1.3 : 1
    return this.name === 'satellites' && s.phase === 'deploy' ? 2.5 : hurry(s)
  }

  protected hold(): Input { return this.name === 'satellites' ? { ...idle, steer: this.hand } : idle }

  protected command(s: State): Input {
    if (this.name === 'satellites') return this.due ? { ...idle, engine: true } : pilot({ ...s, tilt: s.tilt - this.side * SIDEWAYS })
    if (this.name === 'dragon') return this.steering ? { ...pilot({ ...s, y: s.depot!.y }), throttle: this.hand } : pilot(s) // flies in, however high it is
    if (this.steering && (this.name !== 'land' || gliding(s))) {
      const moon = this.name === 'moon', off = Math.abs(this.error())
      const wanted = clamp((moon ? 0.12 : 0.3) * off, 1.2, 8) * (moon ? Math.min(1, this.up / 40) : 1) // m/s sideways: gentle near the middle, and near the Moon's ground
      const steer = this.up < -1.5 * s.vy ? 0 : (this.hand * wanted) / glideSpeed(s) // stands up straight for the last moment
      if (this.name === 'land') return { ...pilot(s), steer }
      const wait = moon && this.up < 60 && this.since < 32 && (off > this.plan.close || Math.abs(s.vx) > SOFT) // hovers a while, then comes down, lined up or not
      return { steer, throttle: !wait ? -1 : this.up < 45 && s.vy < 0 ? 1 : 0, engine: false }
    }
    if (this.name === 'moon' || !returning(s)) return pilot(s)
    const aim = this.name === 'land' ? this.beside - 6 : this.beside // the wind-down before the pad carries it 6 m east
    return pilot({ ...s, x: s.x - aim, impact: s.impact - aim })
  }

  tick(dt: number): number {
    if (this.missed) return 0
    if (this.steering) {
      this.reply = null
      const s = this.state
      if (this.name === 'tower') s.auto = false // hovers down instead
      this.save()
      this.drift = Math.abs(s.vx)
      this.off = Math.abs(this.error())
      if (this.name === 'dragon' && fromDepot(s).gap < 0.5 && this.off > portOf(s).wide) return this.miss(this.plan.tip)
    }
    const steering = this.steering, was = this.state, passed = super.tick(dt)
    if (steering) {
      this.since += passed
      if (this.name === 'land') this.beside = clamp(this.beside + this.hand * AIM_SPEED * passed, -40, 40)
    }
    if (this.state !== was) { // docked, and on the way home
      this.marks[0] = this.off <= this.plan.close
      this.count()
    }
    return passed
  }

  private miss(tip: Word) {
    this.missed = tip
    this.hand = 0
    return 0
  }

  protected finish() {
    const s = this.state, off = Math.abs(this.error())
    if (!s.result!.ok) return void this.miss(off > missLimit(s) ? this.plan.tip : 'tipLetGo')
    if (this.name === 'satellites') { if (!this.marks.includes(true)) return void this.miss('tipAim') }
    else if (this.name !== 'dragon') {
      this.marks[1] = off <= this.plan.close
      this.marks[2] = this.drift <= SOFT
    }
    this.done = true
    this.count()
  }
}
