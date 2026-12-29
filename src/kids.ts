// Kids' rides: the autopilot flies, and waits at the big moments for one press. Nothing here touches the page.
import { fly, pilot, startOf } from './guidance.ts'
import { fromDepot } from './moon.ts'
import { baseY, DT, step, type Input, type Leg, type Part, type State } from './sim.ts'
import type { VehicleId } from './vehicles.ts'

export type Lang = 'en' | 'id'
export const WORDS = {
  menu: { en: 'Kids’ rides', id: 'Mode Anak' },
  pick: { en: 'Pick a rocket ride!', id: 'Pilih roketmu!' },
  landRide: { en: 'Land the rocket', id: 'Daratkan roket' },
  towerRide: { en: 'Tower catch', id: 'Tangkap roket' },
  satellitesRide: { en: 'Send satellites', id: 'Kirim satelit' },
  dragonRide: { en: 'Ride the Dragon', id: 'Naik Dragon' },
  moonRide: { en: 'Fly to the Moon', id: 'Terbang ke Bulan' },

  ready: { en: 'Press GO to blast off!', id: 'Tekan AYO, meluncur!' },
  flying: { en: 'Up, up and away!', id: 'Terbang tinggi!' },
  split: { en: 'Time to split in two!', id: 'Saatnya berpisah!' },
  turn: { en: 'Now fly back home!', id: 'Ayo putar, pulang!' },
  land: { en: 'Slow down and land!', id: 'Turun pelan-pelan!' },
  help: { en: 'I’ll help you land!', id: 'Aku bantu mendarat!' },
  landed: { en: 'Hooray! You landed it!', id: 'Hore, kamu berhasil!' },
  arms: { en: 'Into the big arms!', id: 'Masuk ke lengan besar!' },
  caught: { en: 'Great catch!', id: 'Hore, tertangkap!' },
  moon: { en: 'Land on the Moon!', id: 'Mendarat di Bulan!' },
  onMoon: { en: 'You’re on the Moon!', id: 'Kita sampai di Bulan!' },
  send: { en: 'Send out a satellite!', id: 'Ayo kirim satelit!' },
  one: { en: 'One! Send another!', id: 'Satu! Kirim lagi!' },
  two: { en: 'Two! One more!', id: 'Dua! Satu lagi!' },
  three: { en: 'Three! Great job!', id: 'Tiga! Kamu hebat!' },
  park: { en: 'Park at the station!', id: 'Parkir di stasiun!' },
  hello: { en: 'Hello, astronauts!', id: 'Halo, astronaut!' },
  chutes: { en: 'Open the parachutes!', id: 'Buka parasutnya!' },
  floating: { en: 'Floating down!', id: 'Melayang turun!' },
  splash: { en: 'Splash! You did it!', id: 'Byur! Kamu berhasil!' },

  goKey: { en: 'GO!', id: 'AYO!' },
  waitKey: { en: 'Wait', id: 'Tunggu' },
  splitKey: { en: 'Split!', id: 'Lepas!' },
  turnKey: { en: 'Turn!', id: 'Putar!' },
  landKey: { en: 'Land!', id: 'Turun!' },
  catchKey: { en: 'Catch!', id: 'Tangkap' },
  sendKey: { en: 'Send!', id: 'Kirim!' },
  parkKey: { en: 'Park!', id: 'Parkir!' },
  openKey: { en: 'Open!', id: 'Buka!' },
  againKey: { en: 'Again!', id: 'Lagi!' },

  play: { en: 'Play!', id: 'Main!' },
  home: { en: 'Home', id: 'Beranda' },
  sound: { en: 'Sound', id: 'Suara' },
  pause: { en: 'Pause', id: 'Jeda' }, // these three are only read by screen readers
  camera: { en: 'Change the camera', id: 'Ganti kamera' },
  stars: { en: 'stars out of 3', id: 'bintang dari 3' },
} satisfies Record<string, Record<Lang, string>>
export type Word = keyof typeof WORDS

/** Something the child does. The pilot stops there until the button is pressed or the time is up. */
interface Moment {
  when: (s: State, engine: boolean) => boolean // engine: the pilot is about to press the engine key
  say: Word
  key: Word
  icon: string
  then?: (s: State) => Word // said after the press, if not the same sentence
  untimed?: boolean
  landing?: boolean // "I'll help you land!" if the time runs out
}

interface Flight { id: VehicleId; part: Part; from: Leg; only?: boolean; until?: (s: State) => boolean; with?: Partial<State> }

const send = (say: Word, then?: Word): Moment => ({ when: (s, engine) => engine && s.phase === 'deploy', say, key: 'sendKey', icon: 'satellite', then: then && (() => then) })

const ride = (name: Word, stars: number, flights: Flight[], moments: Moment[], cheer: Word) => ({ name, stars, flights, moments, cheer })
/** stars: given at the start, for the part of the mission the ride skips. */
export const RIDES = {
  land: ride('landRide', 0, [{ id: 'falcon', part: 'full', from: 'ascent' }], [
    { when: (s) => s.phase === 'pad', say: 'ready', key: 'goKey', icon: 'launch', then: () => 'flying', untimed: true },
    { when: (s, engine) => engine && s.phase === 'ascent', say: 'split', key: 'splitKey', icon: 'split' },
    { when: (s) => s.phase === 'boostback', say: 'turn', key: 'turnKey', icon: 'turn' },
    { when: (s, engine) => engine && s.phase === 'landing', say: 'land', key: 'landKey', icon: 'land', landing: true },
  ], 'landed'),
  tower: ride('towerRide', 2, [{ id: 'starship', part: 'full', from: 'landing' }], [
    { when: (_, engine) => engine, say: 'arms', key: 'catchKey', icon: 'catch', landing: true },
  ], 'caught'),
  satellites: ride('satellitesRide', 0, [{ id: 'starship', part: 'launch', from: 'satellites', only: true, until: (s) => s.door === 1, with: { sats: 3 } }],
    [send('send', 'one'), send('one', 'two'), send('two', 'three')], 'three'),
  dragon: ride('dragonRide', 1, [
    { id: 'falcon', part: 'crew', from: 'docking', only: true },
    { id: 'falcon', part: 'crew', from: 'splashdown', until: (s) => s.y < 6_300 },
  ], [
    { when: () => true, say: 'park', key: 'parkKey', icon: 'dock', then: (s) => (s.phase === 'docking' && !s.docked ? 'park' : 'hello') },
    { when: (s, engine) => engine && s.phase === 'splashdown', say: 'chutes', key: 'openKey', icon: 'parachute', then: () => 'floating' },
  ], 'splash'),
  moon: ride('moonRide', 2, [{ id: 'starship', part: 'moon', from: 'touchdown', until: (s) => baseY(s) < 400 }], [
    { when: (s) => s.engines === 0, say: 'moon', key: 'landKey', icon: 'land', landing: true }, // down to the small engines
  ], 'onMoon'),
}
export type RideName = keyof typeof RIDES

const WAIT = 6 // seconds to press the button
const SLOW = 0.05 // how fast the flight goes on meanwhile
const idle: Input = { steer: 0, throttle: 0, engine: false }

/** Game seconds per real second. Quicker than timeWarp(): a small child waits a few seconds, not a minute. */
function hurry(s: State): number {
  switch (s.phase) {
    case 'ascent': return s.y < 400 ? 1 : s.y < 3_000 ? 5 : 15
    case 'boostback': return s.on ? 10 : 3
    case 'descent': return s.on ? 6 : s.y > 75_000 ? 90 : 12
    case 'landing': return s.id === 'falcon' && s.on && baseY(s) > 700 ? 2 : 1
    case 'docking': return s.docked ? 1 : fromDepot(s).gap > 5 ? 9 : 3
    case 'touchdown': return baseY(s) > 60 ? 3 : 2
    case 'splashdown': return s.chutes === 2 ? (s.chuteAge > 7 && s.y > 25 ? 40 : 1) : s.chuteAge > 4 ? 12 : 1
    default: return 1
  }
}

export class Ride {
  state: State
  stars: number
  open = false // the button is waiting for a press
  left = 1 // share of the time left to press it
  done = false
  readonly cheer: Word
  private flights: State[]
  private moments: Moment[]
  private at = 0 // the moment that is open or comes next
  private helped = false
  private due = false // the pilot has yet to do what was just pressed

  constructor(name: RideName) {
    const { stars, flights, moments, cheer } = RIDES[name]
    this.flights = flights.map(({ id, part, from, only, until, with: extra }) => {
      const s = Object.assign(startOf(id, part, true, from, only), { auto: true }, extra)
      return until ? fly(s, until) : s
    })
    this.state = this.flights.shift()!
    this.stars = stars
    this.moments = moments
    this.cheer = cheer
  }

  get timed() { return !this.moments[this.at]?.untimed }
  get say(): Word {
    if (this.done) return this.cheer
    const last = this.moments[this.at - 1]
    if (this.open || !last) return this.moments[this.at].say
    return this.helped && last.landing ? 'help' : last.then?.(this.state) ?? last.say
  }
  get key(): Word { return this.done ? 'againKey' : this.open ? this.moments[this.at].key : 'waitKey' }
  get icon() { return this.done ? 'launch' : (this.open ? this.moments[this.at] : this.moments[this.at - 1] ?? this.moments[0]).icon }

  /** Returns whether the press counted. */
  press(): boolean {
    if (!this.open) return false
    if (this.timed && this.at < this.moments.length - 1) this.stars++ // the last star comes at the end, whoever pressed
    this.next(false)
    return true
  }

  private next(helped: boolean) {
    this.open = false
    this.helped = helped
    this.due = true
    this.at++
  }

  /** Flies on for dt real seconds and returns the game seconds that passed. */
  tick(dt: number): number {
    if (this.done) return 0
    if (this.open && this.timed && (this.left -= dt / WAIT) <= 0) this.next(true)
    const s = this.state
    const still = s.phase === 'pad' || s.phase === 'docking' || s.phase === 'deploy' // nothing runs away while waiting here
    const time = Math.min(dt, 0.1) * (!this.open ? hurry(s) : still ? 1 : SLOW)
    const steps = Math.ceil(time / DT)
    let input = idle
    for (let i = 0; i < steps && !s.result; i++) {
      if (!this.open && i % 4 === 0) {
        input = pilot(s)
        if (this.due) this.due = false
        else if (this.moments[this.at]?.when(s, input.engine)) {
          this.open = true
          this.left = 1
          input = idle
          if (!still) return (i * time) / steps
        }
      }
      step(s, input, time / steps)
      input = { ...input, engine: false }
    }
    if (s.result) {
      const next = this.flights.shift()
      if (next) this.state = next
      else {
        this.done = true
        this.stars++
      }
    }
    return time
  }
}
