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

  // Ages 8 and up
  age: { en: 'How old are you?', id: 'Umurmu berapa?' },
  oneButton: { en: 'One big button', id: 'Satu tombol besar' },
  youSteer: { en: 'You steer', id: 'Kamu pilotnya' },
  splitGreen: { en: 'Split in the green!', id: 'Lepas saat hijau!' },
  turnGreen: { en: 'Turn in the green!', id: 'Putar saat hijau!' },
  brakeGreen: { en: 'Brake in the green!', id: 'Rem saat hijau!' },
  openGreen: { en: 'Open in the green!', id: 'Buka saat hijau!' },
  brakeKey: { en: 'Brake!', id: 'Rem!' },
  perfect: { en: 'Perfect timing!', id: 'Waktunya pas!' },
  early: { en: 'A bit early!', id: 'Agak terlalu cepat!' },
  late: { en: 'A bit late!', id: 'Agak terlambat!' },
  toPad: { en: 'Steer to the middle!', id: 'Arahkan ke tengah!' },
  toArms: { en: 'Line up with the arms!', id: 'Sejajarkan ke lengan!' },
  toDoor: { en: 'Line up with the door!', id: 'Sejajarkan ke pintu!' },
  toSpot: { en: 'Fly to the flat spot!', id: 'Ke tempat datar!' },
  aim: { en: 'Turn, then send!', id: 'Putar, lalu kirim!' },
  loading: { en: 'Next one coming!', id: 'Satelit berikutnya!' },
  onTarget: { en: 'Right on target!', id: 'Tepat arah!' },
  offTarget: { en: 'Oops, wrong way!', id: 'Ups, salah arah!' },

  soClose: { en: 'So close!', id: 'Hampir!' },
  tipPad: { en: 'You came down beside the pad. Start steering a little earlier.', id: 'Kamu turun di samping landasan. Coba arahkan sedikit lebih awal.' },
  tipArms: { en: 'You came down beside the arms. Get in the green, then let go.', id: 'Kamu turun di samping lengan. Masuk ke hijau, lalu lepaskan.' },
  tipSpot: { en: 'You came down beside the flat spot. Start steering a little earlier.', id: 'Kamu turun di samping tempat datar. Coba arahkan sedikit lebih awal.' },
  tipLetGo: { en: 'You were still moving sideways. Let go of the arrow a little sooner.', id: 'Kamu masih bergerak ke samping. Lepaskan panahnya sedikit lebih cepat.' },
  tipDoor: { en: 'You missed the door. Get in the green before you arrive.', id: 'Pintunya terlewat. Masuk ke hijau sebelum sampai.' },
  tipAim: { en: 'No satellite stayed in orbit. Turn into the green before you send.', id: 'Tidak ada satelit di orbit. Putar ke hijau sebelum mengirim.' },

  greatLanding: { en: 'What a landing!', id: 'Pendaratan hebat!' },
  greatCatch: { en: 'What a catch!', id: 'Tangkapan hebat!' },
  allSent: { en: 'Your satellites are flying!', id: 'Satelitmu terbang!' },
  goodTiming: { en: 'Good timing', id: 'Waktunya pas' },
  middle: { en: 'Close to the middle', id: 'Dekat ke tengah' },
  softLanding: { en: 'Soft landing', id: 'Mendarat lembut' },
  softCatch: { en: 'Soft catch', id: 'Tangkapan lembut' },
  sat1: { en: 'Satellite 1 on target', id: 'Satelit 1 tepat arah' },
  sat2: { en: 'Satellite 2 on target', id: 'Satelit 2 tepat arah' },
  sat3: { en: 'Satellite 3 on target', id: 'Satelit 3 tepat arah' },
  neatDocking: { en: 'Neat docking', id: 'Berlabuh rapi' },
  smallChutes: { en: 'Small parachutes on time', id: 'Parasut kecil tepat waktu' },
  bigChutes: { en: 'Big parachutes on time', id: 'Parasut besar tepat waktu' },

  fact: { en: 'For real', id: 'Tahukah kamu?' },
  landFact: { en: 'A real Falcon 9 booster is about 42 metres tall, and it lands by itself.', id: 'Booster Falcon 9 asli tingginya sekitar 42 meter dan mendarat sendiri.' },
  towerFact: { en: 'The tower’s arms caught a real Super Heavy booster for the first time in October 2024.', id: 'Lengan menara pertama kali menangkap booster Super Heavy asli pada Oktober 2024.' },
  satellitesFact: { en: 'Up here, a satellite goes all the way around Earth in about 90 minutes.', id: 'Di sini, satelit mengelilingi Bumi dalam waktu sekitar 90 menit.' },
  dragonFact: { en: 'Dragon comes home so fast that the air around it glows hot.', id: 'Dragon pulang begitu cepat sampai udara di sekitarnya menyala panas.' },
  moonFact: { en: 'On the Moon you weigh about six times less than on Earth.', id: 'Di Bulan, beratmu kira-kira enam kali lebih ringan daripada di Bumi.' },

  height: { en: 'Height', id: 'Tinggi' },
  speed: { en: 'Speed', id: 'Laju' },
  distance: { en: 'Distance', id: 'Jarak' },
  left: { en: 'Left', id: 'Kiri' }, // these four are only read by screen readers
  right: { en: 'Right', id: 'Kanan' },
  up: { en: 'Up', id: 'Naik' },
  down: { en: 'Down', id: 'Turun' },
} satisfies Record<string, Record<Lang, string>>
export type Word = keyof typeof WORDS

/** Something the child does. The pilot stops there until the button is pressed or the time is up. */
export interface Moment {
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
export const idle: Input = { steer: 0, throttle: 0, engine: false }

/** Game seconds per real second. Quicker than timeWarp(): a small child waits a few seconds, not a minute. */
export function hurry(s: State): number {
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
  protected flights: State[]
  protected moments: Moment[]
  protected at = 0 // the moment that is open or comes next
  private helped = false
  protected due = false // the pilot has yet to do what was just pressed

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

  protected next(helped: boolean) {
    this.open = false
    this.helped = helped
    this.due = true
    this.at++
  }

  // What the rides for older children do differently (young.ts)
  protected get wait() { return WAIT }
  protected pace(s: State) { return hurry(s) }
  protected command(s: State): Input { return pilot(s) }
  protected hold(): Input { return idle } // while the button waits
  protected finish() {
    this.done = true
    this.stars++
  }

  /** Flies on for dt real seconds and returns the game seconds that passed. */
  tick(dt: number): number {
    if (this.done) return 0
    if (this.open && this.timed && (this.left -= dt / this.wait) <= 0) this.next(true)
    const s = this.state
    const still = s.phase === 'pad' || s.phase === 'docking' || s.phase === 'deploy' // nothing runs away while waiting here
    const time = Math.min(dt, 0.1) * (!this.open ? this.pace(s) : still ? 1 : SLOW)
    const steps = Math.ceil(time / DT)
    let input = idle
    for (let i = 0; i < steps && !s.result; i++) {
      if (this.open) input = this.hold()
      else if (i % 4 === 0) {
        input = this.command(s)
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
      const next = s.result.ok && this.flights.shift()
      if (next) this.state = next
      else this.finish()
    }
    return time
  }
}
