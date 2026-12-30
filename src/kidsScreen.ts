// The kids' rides on the page: cards, speech bubble, the one big button, stars, and reading aloud.
import type { Sound } from './audio.ts'
import { $ } from './hud.ts'
import { Ride, RIDES, WORDS, type Lang, type RideName, type Word } from './kids.ts'
import { inPlace } from './sim.ts'
import type { CameraMode, View } from './view.ts'
import { YoungRide } from './young.ts'

const ICONS = import.meta.glob<string>('./kids/*.svg', { query: '?raw', import: 'default', eager: true })
const icon = (name: string) => ICONS[`./kids/${name}.svg`]
const STAR = '<svg viewBox="0 0 100 100"><path d="M50 6L64 35L96 39L73 62L79 94L50 79L21 94L27 62L4 39L36 35Z"/></svg>'
const VIEWS: CameraMode[] = ['Kids chase', 'Steady kids chase', 'Ground', 'Steady ground', 'Onboard']
const VOICE = { en: /^en/i, id: /^(id|ind?)(?![a-z])/i } // Android writes "in_ID" or "ind"
const REST = 1.5 // seconds before Again works, so the last hurried taps don't start a new ride

const ARROW = '<svg viewBox="0 0 100 100"><path d="M45 12L12 50L45 88V66H88V34H45Z"/></svg>'
const HANDS: Record<string, number> = { ArrowLeft: -1, KeyA: -1, ArrowDown: -1, KeyS: -1, ArrowRight: 1, KeyD: 1, ArrowUp: 1, KeyW: 1 }
const BEST = 'booster-home-young' // most stars of each ride for ages 8 and up

export class KidsScreen {
  ride: Ride | null = null
  private name: RideName = 'land'
  private young = false // ages 8 and up
  private best: Partial<Record<RideName, number>> = {}
  private held = new Map<string | number, number>() // arrow keys and fingers that are down
  private readAt = 0
  private view: View
  private sound: Sound
  private leave: () => void
  private lang: Lang = /^id\b/i.test(navigator.language) ? 'id' : 'en'
  private looking = 0
  private said = ''
  private rest = 0
  private muted = false // as it was before the kids' rides: phones can't switch it back in the normal game
  private covered = 0 // frames the cards stay up: the first picture of a rocket can take seconds to build
  private root = $('kids')
  private paused = $<HTMLDialogElement>('kids-paused')

  constructor(view: View, sound: Sound, leave: () => void) {
    this.view = view
    this.sound = sound
    this.leave = leave
    try { this.best = JSON.parse(localStorage.getItem(BEST) ?? '{}') ?? {} } catch { /* storage is off: the stars last until the page closes */ }
    if (location.hash.startsWith('#stars=')) { // from the old address, see redirect/
      try {
        const old = JSON.parse(decodeURIComponent(location.hash.slice(7)))
        for (const name of Object.keys(RIDES) as RideName[]) if ([1, 2, 3].includes(old[name])) this.best[name] = Math.max(this.best[name] ?? 0, old[name])
        localStorage.setItem(BEST, JSON.stringify(this.best))
      } catch { /* a broken link, or storage is off */ }
      history.replaceState(null, '', location.pathname)
    }
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-icon]')) e.innerHTML = icon(e.dataset.icon!)
    $('kids-stars').innerHTML = STAR.repeat(3)
    $('kids-confetti').innerHTML = Array.from({ length: 36 }, (_, i) =>
      `<i style="left:${(i * 37) % 100}%;background:${['#ffc42e', '#e8590c', '#fff', '#2f7fc1'][i % 4]};animation-delay:${((i * 53) % 30) / 10}s"></i>`).join('')
    if ('speechSynthesis' in window) speechSynthesis.getVoices() // browsers load the list on the first call

    $('kids-cards').addEventListener('click', (e) => {
      const name = (e.target as Element).closest<HTMLElement>('[data-ride]')?.dataset.ride
      if (name) this.choose(e.target as Element, name as RideName)
    })
    for (const card of $('kids-cards').children) card.insertAdjacentHTML('beforeend', `<em role="img">${STAR.repeat(3)}</em>`)
    $('kids-age').addEventListener('click', (e) => {
      const age = (e.target as Element).closest<HTMLElement>('[data-age]')?.dataset.age
      if (!age) return
      this.young = age === '8'
      this.show()
    })
    for (const b of $('kids-steer').querySelectorAll('button')) {
      b.innerHTML = ARROW
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); this.held.set(e.pointerId, Number(b.dataset.hand)) })
      b.addEventListener('lostpointercapture', (e) => this.held.delete(e.pointerId)) // also after a finger that was cancelled
      b.addEventListener('mousedown', (e) => e.preventDefault()) // leaves the focus alone, so Space still works the big button
      b.addEventListener('contextmenu', (e) => e.preventDefault()) // a long press
    }
    addEventListener('keyup', (e) => this.held.delete(e.code))
    $('kids-lang').addEventListener('click', (e) => {
      const lang = (e.target as Element).closest<HTMLElement>('[data-lang]')?.dataset.lang
      if (!lang) return
      this.lang = lang as Lang
      this.words()
      this.say(this.root.className === 'asking' ? 'age' : 'pick')
    })
    $('kids-say').addEventListener('click', () => this.speak())
    $('kids-go').addEventListener('click', () => this.go())
    $('kids-camera').addEventListener('click', () => this.nextCamera())
    $('kids-pause').addEventListener('click', () => this.pause())
    $('kids-home').addEventListener('click', () => (this.ride ? this.show() : this.root.className === 'asking' ? this.close() : this.ask()))
    $('kids-play').addEventListener('click', () => this.paused.close())
    $('kids-quit').addEventListener('click', () => this.show())
    $('kids-sound').addEventListener('click', () => {
      this.sound.setMuted(!this.sound.muted)
      this.words()
      this.speak()
    })
    this.paused.addEventListener('close', () => { if (this.ride) this.sound.start() }) // phones stop the sound when you switch apps
    this.words()
  }

  get camera() { return VIEWS[this.looking] }
  get quiet() { return !this.ride || this.paused.open }

  /** Which rides: 4 to 7, or 8 and up. */
  ask() {
    if (this.root.hidden) this.muted = this.sound.muted
    this.root.hidden = false
    this.root.className = 'asking'
    this.words()
    this.said = ''
    this.say('age')
    $('kids-age').querySelector<HTMLElement>(`[data-age="${this.young ? 8 : 4}"]`)!.focus()
  }

  /** The cards. */
  show() {
    this.ride = null
    this.paused.close()
    this.root.className = 'picking'
    this.root.dataset.age = this.young ? '8' : '4'
    this.words()
    this.said = ''
    this.say('pick')
    $('kids-cards').querySelector<HTMLElement>(`[data-ride=${this.name}]`)!.focus()
  }

  private close() {
    this.view.spot.visible = false
    this.sound.setMuted(this.muted)
    this.root.hidden = true
    this.hush()
    this.leave()
  }

  /** The chosen card rocks until the ride is ready. */
  private choose(card: Element, name: RideName) {
    this.sound.start()
    for (const b of $('kids-cards').children) b.classList.toggle('chosen', b.contains(card))
    this.root.className = 'picking loading'
    requestAnimationFrame(() => setTimeout(() => this.start(name, 2))) // after the page has shown it
  }

  private start(name: RideName, covered = 0) {
    this.name = name
    this.ride = this.young ? new YoungRide(name) : new Ride(name)
    this.view.spot.visible = this.young && name === 'moon'
    this.looking = 0
    this.said = ''
    this.view.reset(this.ride.state)
    this.covered = covered
    if (!covered) this.begin()
  }

  private begin() {
    this.root.className = ''
    this.draw()
    $('kids-go').focus()
  }

  private go() {
    if (!this.ride) return
    if (this.ride instanceof YoungRide && this.ride.missed) {
      if (this.rest > 0) return
      this.ride.retry()
      this.view.reset(this.ride.state)
      this.root.className = ''
      this.draw()
      return
    }
    if (!this.ride.done) { if (this.ride.press()) this.sound.tone(784, 0, 0.25) }
    else if (this.rest <= 0) this.start(this.name)
  }

  private nextCamera() {
    this.looking = (this.looking + 1) % VIEWS.length
    this.view.resetTurn()
  }

  pause() {
    this.held.clear()
    if (!this.ride || this.ride.done || this.paused.open) return
    this.words()
    this.hush()
    this.paused.showModal()
  }

  /** Takes every key while the kids' rides are open. */
  key(e: KeyboardEvent): boolean {
    if (this.root.hidden) return false
    if (this.ride && !this.paused.open && HANDS[e.code]) { e.preventDefault(); this.held.set(e.code, HANDS[e.code]) }
    if (this.ride && !this.paused.open && !e.repeat) {
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); this.go() }
      if (e.code === 'KeyC') this.nextCamera()
      if (e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); this.pause() }
    }
    return true
  }

  /** Flies on and returns the game seconds that passed. */
  frame(dt: number): number {
    const ride = this.ride
    if (!ride || this.paused.open) return 0
    if (this.covered) {
      if (--this.covered === 0) this.begin()
      return 0
    }
    const young = ride instanceof YoungRide ? ride : null
    if (ride.done || young?.missed) {
      this.rest -= dt
      this.draw()
      return 0
    }
    if (young) young.hand = Math.sign([...this.held.values()].reduce((a, b) => a + b, 0))
    const was = ride.state, { upper, sats, chutes } = was, placed = inPlace(was)
    const passed = ride.tick(dt)
    const s = ride.state
    if (s !== was) { // the next part of the ride happens somewhere else
      this.view.reset(s)
      $('later').textContent = ''
      $('later').animate([{ opacity: 1 }, { opacity: 0 }], 900)
    } else if (s.sats < sats) this.sound.deploy(inPlace(s) > placed)
    else if (s.upper && !upper || s.chutes > chutes) this.sound.clunk()
    if (ride.done) {
      this.rest = REST
      this.sound.success()
      this.root.className = 'done'
      if (young) this.keep(young)
    } else if (young?.missed) {
      this.rest = REST
      this.held.clear()
      this.sound.tone(294, 0, 0.4)
      this.root.className = 'missed'
    }
    this.draw()
    return passed
  }

  /** The end of a ride for ages 8 and up. */
  private keep(ride: YoungRide) {
    this.best[this.name] = Math.max(this.best[this.name] ?? 0, ride.stars)
    try { localStorage.setItem(BEST, JSON.stringify(this.best)) } catch { /* see above */ }
    $('kids-result').querySelector('ul')!.innerHTML = ride.plan.rows.map((row, i) => `<li class="${ride.marks[i] ? 'on' : ''}">${STAR}${WORDS[row][this.lang]}</li>`).join('')
    $('kids-result').querySelector('span')!.textContent = WORDS[ride.plan.fact][this.lang]
  }

  /** What only the rides for ages 8 and up have. */
  private drawYoung(ride: YoungRide) {
    const { upright, missed, now, still } = ride, steering = ride.steering
    if (missed) {
      const tip = WORDS[missed][this.lang]
      $('kids-miss').querySelector('p')!.textContent = tip
      this.tell(`${WORDS.soClose[this.lang]} ${tip}`)
    }
    $('kids-go').classList.toggle('timing', ride.open && ride.timed)
    $('kids-go').classList.toggle('now', now && (ride.timed || this.name === 'satellites'))
    $('kids-go').hidden = steering && !ride.open && this.name !== 'satellites' // nothing to press
    this.root.dataset.steer = !steering ? '' : upright ? 'y' : 'x'
    if (steering) {
      const { at, green, good } = ride.aim, bar = $('kids-bar')
      bar.style.setProperty('--at', at.toFixed(3))
      bar.style.setProperty('--green', green.toFixed(3))
      bar.classList.toggle('good', good && (this.name !== 'satellites' || still))
      const hand = Math.sign([...this.held.values()].reduce((a, b) => a + b, 0))
      for (const b of $('kids-steer').querySelectorAll('button')) {
        b.ariaLabel = WORDS[upright ? (b.dataset.hand === '1' ? 'up' : 'down') : b.dataset.hand === '1' ? 'right' : 'left'][this.lang]
        b.classList.toggle('held', b.dataset.hand === String(hand))
      }
    }
    if (performance.now() - this.readAt < 150) return // numbers that change on every frame can't be read
    this.readAt = performance.now()
    const { far, fast } = ride.readout, local = (n: number, digits = 0) => n.toLocaleString(this.lang === 'id' ? 'id-ID' : 'en-US', { maximumFractionDigits: digits })
    const [first, second] = $('kids-read').querySelectorAll('b')
    $('kids-read').querySelector('span')!.textContent = WORDS[ride.state.depot ? 'distance' : 'height'][this.lang]
    first.textContent = far < 10_000 ? `${local(far)} m` : `${local(far / 1000)} km`
    second.textContent = `${local(fast, fast < 10 ? 1 : 0)} m/s`
  }

  private draw() {
    const ride = this.ride!, { open, left, timed, stars, done } = ride
    const missed = ride instanceof YoungRide && ride.missed, key = missed ? 'againKey' : ride.key, picture = missed ? 'turn' : ride.icon
    $('kids-go').hidden = false
    if (ride instanceof YoungRide) this.drawYoung(ride)
    if (!missed) this.say(ride.say)
    const go = $('kids-go'), wait = done || missed ? this.rest > 0 : !open
    if (go.dataset.key !== `${key} ${picture} ${this.lang}`) {
      go.dataset.key = `${key} ${picture} ${this.lang}`
      go.querySelector('i')!.innerHTML = icon(picture)
      go.querySelector('span')!.textContent = WORDS[key][this.lang]
    }
    go.classList.toggle('wait', wait)
    $('kids-camera').classList.toggle('steady', this.camera.startsWith('Steady'))
    go.ariaDisabled = String(wait)
    go.style.setProperty('--time', String(open && timed ? Math.max(0, left) : 1))
    ;[...$('kids-stars').children].forEach((star, i) => star.classList.toggle('on', i < stars))
    $('kids-stars').ariaLabel = `${stars} ${WORDS.stars[this.lang]}`
  }

  /** Puts everything that stays on the screen in the chosen language. */
  private words() {
    const word = (w: Word) => WORDS[w][this.lang]
    this.root.lang = this.lang
    $('kids-open').textContent = word('menu')
    $('kids-open').lang = this.lang
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-ride]')) e.querySelector('span')!.textContent = word(RIDES[e.dataset.ride as RideName].name)
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-word]')) e.textContent = word(e.dataset.word as Word)
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-label]')) e.ariaLabel = word(e.dataset.label as Word)
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-lang]')) e.ariaPressed = String(e.dataset.lang === this.lang)
    $('kids-sound').ariaPressed = String(!this.sound.muted)
    for (const card of $('kids-cards').querySelectorAll<HTMLElement>('[data-ride]')) {
      const stars = this.best[card.dataset.ride as RideName] ?? 0, row = card.querySelector('em')!
      ;[...row.children].forEach((star, i) => star.classList.toggle('on', i < stars))
      row.ariaLabel = `${stars} ${word('stars')}`
    }
  }

  private say(word: Word) { this.tell(WORDS[word][this.lang]) }

  private tell(text: string) {
    if (text === this.said) return
    this.said = text
    $('kids-say').querySelector('span')!.textContent = text
    this.speak()
  }

  private hush() { if ('speechSynthesis' in window) speechSynthesis.cancel() }

  private speak() {
    this.hush()
    if (this.sound.muted || !('speechSynthesis' in window)) return
    const voices = speechSynthesis.getVoices()
    const voice = voices.find((v) => VOICE[this.lang].test(v.lang))
    if (voices.length && !voice) return // an English voice would garble Indonesian
    const u = new SpeechSynthesisUtterance(this.said)
    u.lang = this.lang === 'id' ? 'id-ID' : 'en-US'
    if (voice) u.voice = voice
    u.rate = 0.9
    speechSynthesis.speak(u)
  }
}
