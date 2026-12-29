// The kids' rides on the page: cards, speech bubble, the one big button, stars, and reading aloud.
import type { Sound } from './audio.ts'
import { $ } from './hud.ts'
import { Ride, RIDES, WORDS, type Lang, type RideName, type Word } from './kids.ts'
import type { CameraMode, View } from './view.ts'

const ICONS = import.meta.glob<string>('./kids/*.svg', { query: '?raw', import: 'default', eager: true })
const icon = (name: string) => ICONS[`./kids/${name}.svg`]
const STAR = '<svg viewBox="0 0 100 100"><path d="M50 6L64 35L96 39L73 62L79 94L50 79L21 94L27 62L4 39L36 35Z"/></svg>'
const VIEWS: CameraMode[] = ['Kids chase', 'Steady kids chase', 'Ground', 'Steady ground', 'Onboard']
const VOICE = { en: /^en/i, id: /^(id|ind?)(?![a-z])/i } // Android writes "in_ID" or "ind"
const REST = 1.5 // seconds before Again works, so the last hurried taps don't start a new ride

export class KidsScreen {
  ride: Ride | null = null
  private name: RideName = 'land'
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
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-icon]')) e.innerHTML = icon(e.dataset.icon!)
    $('kids-stars').innerHTML = STAR.repeat(3)
    $('kids-confetti').innerHTML = Array.from({ length: 36 }, (_, i) =>
      `<i style="left:${(i * 37) % 100}%;background:${['#ffc42e', '#e8590c', '#fff', '#2f7fc1'][i % 4]};animation-delay:${((i * 53) % 30) / 10}s"></i>`).join('')
    if ('speechSynthesis' in window) speechSynthesis.getVoices() // browsers load the list on the first call

    $('kids-cards').addEventListener('click', (e) => {
      const name = (e.target as Element).closest<HTMLElement>('[data-ride]')?.dataset.ride
      if (name) this.choose(e.target as Element, name as RideName)
    })
    $('kids-lang').addEventListener('click', (e) => {
      const lang = (e.target as Element).closest<HTMLElement>('[data-lang]')?.dataset.lang
      if (!lang) return
      this.lang = lang as Lang
      this.words()
      this.say('pick')
    })
    $('kids-say').addEventListener('click', () => this.speak())
    $('kids-go').addEventListener('click', () => this.go())
    $('kids-camera').addEventListener('click', () => this.nextCamera())
    $('kids-pause').addEventListener('click', () => this.pause())
    $('kids-home').addEventListener('click', () => (this.ride ? this.show() : this.close()))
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

  /** The cards. */
  show() {
    if (this.root.hidden) this.muted = this.sound.muted
    this.ride = null
    this.paused.close()
    this.root.hidden = false
    this.root.className = 'picking'
    this.words()
    this.said = ''
    this.say('pick')
    $('kids-cards').querySelector<HTMLElement>(`[data-ride=${this.name}]`)!.focus()
  }

  private close() {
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
    this.ride = new Ride(name)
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
    if (!this.ride.done) { if (this.ride.press()) this.sound.tone(784, 0, 0.25) }
    else if (this.rest <= 0) this.start(this.name)
  }

  private nextCamera() {
    this.looking = (this.looking + 1) % VIEWS.length
    this.view.resetTurn()
  }

  pause() {
    if (!this.ride || this.ride.done || this.paused.open) return
    this.words()
    this.hush()
    this.paused.showModal()
  }

  /** Takes every key while the kids' rides are open. */
  key(e: KeyboardEvent): boolean {
    if (this.root.hidden) return false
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
    if (ride.done) {
      this.rest -= dt
      this.draw()
      return 0
    }
    const was = ride.state, { upper, sats, chutes } = was
    const passed = ride.tick(dt)
    const s = ride.state
    if (s !== was) { // the next part of the ride happens somewhere else
      this.view.reset(s)
      $('later').textContent = ''
      $('later').animate([{ opacity: 1 }, { opacity: 0 }], 900)
    } else if (s.upper && !upper || s.sats < sats || s.chutes > chutes) this.sound.clunk()
    if (ride.done) {
      this.rest = REST
      this.sound.success()
      this.root.className = 'done'
    }
    this.draw()
    return passed
  }

  private draw() {
    const { say, key, icon: picture, open, left, timed, stars, done } = this.ride!
    this.say(say)
    const go = $('kids-go'), wait = done ? this.rest > 0 : !open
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
  }

  private say(word: Word) {
    const text = WORDS[word][this.lang]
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
