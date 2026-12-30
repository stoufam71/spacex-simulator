import { Sound } from './audio.ts'
import { canEscape, crewed } from './dragon.ts'
import { fly, pilot, skipQuiet, startOf } from './guidance.ts'
import { Hangar, MODELS } from './hangar.ts'
import { $, forTouch, LEG_NAMES, phaseName, phasesOf, resetHud, showResult, updateHud } from './hud.ts'
import { KidsScreen } from './kidsScreen.ts'
import { airAt, DT, dynamicPressure, inPlace, LEGS, onPad, step, timeWarp, type Input, type Leg, type Part, type State } from './sim.ts'
import type { VehicleId } from './vehicles.ts'
import { CAMERAS, View, type CameraMode } from './view.ts'

const view = new View($<HTMLCanvasElement>('view'))
const hangar = new Hangar($<HTMLCanvasElement>('view'), $('hangar'), view.reflections, (s) => view.readyCabin(s))
const sound = new Sound()
const kids = new KidsScreen(view, sound, toMenu)
const setup = $<HTMLFormElement>('setup')
const models = $<HTMLFormElement>('models')
const paused = $<HTMLDialogElement>('paused')
const jump = $('jump')
const lengths = setup.elements.namedItem('length') as RadioNodeList
const speeds = setup.elements.namedItem('speed') as RadioNodeList // the menu choice is the only copy of the game speed
const held = new Set<string>()
const touches = new Map<number, string>() // finger on a flight button: the key it stands for

// Shown over the cut to the next scene
const LATER: Partial<Record<State['phase'], string>> = { refuel: 'Near the tanker', tli: 'Tanks full, 45 minutes later', capture: 'Three days later', braking: 'Half an orbit later', descent: 'Half an orbit later', docking: 'The next day, near the space station', retro: 'Six months later', reentry: 'Half an orbit later' }
const later = (s: State) => s.escaped ? undefined : s.phase === 'retro' && s.part === 'cargo' ? 'A month later' : LATER[s.phase]

/** Black, with a few words, then the next scene. */
function cutTo(text: string) {
  $('later').textContent = text
  $('later').animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], 2200)
}

let playing = false
let looking = false // the rocket viewer is open
let chosen: CameraMode = 'Chase'
let engineKey = false
let escapeKey = false
let wasUrgent = false
let state: State = onPad('falcon', 'full', true)
let auto = false // easter egg: type AUTO anywhere and the scripted pilot flies
let typed = ''

function choice() {
  const form = new FormData(setup)
  const id = form.get('id') as VehicleId
  const part = form.get(id === 'falcon' ? 'flight' : 'part') as Part
  const range = form.get('range')
  const leg = form.get('leg') as Leg | null
  const from = range !== 'all' && leg && LEGS[part].includes(leg) ? leg : LEGS[part][0]
  return { id, part, assisted: form.get('mode') === 'assisted', from, only: range === 'only', range }
}

function preview() {
  const { id, part, assisted, from, range } = choice()
  $('parts').hidden = id === 'falcon'
  $('flights').hidden = id !== 'falcon'
  $('legs').hidden = range === 'all'
  if ($('legs').dataset.part !== part) { // keeps the chosen phase if the new mission has it too
    $('legs').dataset.part = part
    $('legs').replaceChildren(...LEGS[part].map((leg) => {
      const label = document.createElement('label')
      label.innerHTML = `<input type="radio" name="leg" value="${leg}"${leg === from ? ' checked' : ''}><span>${LEG_NAMES[leg]}</span>`
      return label
    }))
  }
  $('legs-note').hidden = range !== 'all'
  $('legs-note').textContent = LEGS[part].map((leg) => LEG_NAMES[leg]).join(', ')
  $('mode-note').textContent = forTouch(part === 'escape'
    ? 'The rocket will fail at some moment. Press E to fire the capsule away, then open its parachutes.'
    : part === 'crew' || part === 'cargo'
    ? assisted ? 'Dragon steadies itself. You dock, drop the trunk, brake, steer through the heat and open the parachutes.' : 'Nothing steadies the rocket or Dragon. You stop every turn yourself, and keep the heat shield forward.'
    : part === 'moon'
    ? assisted ? 'The ship steadies itself and sets its own thrust for the landing. You dock, turn it, and light and cut the engines.' : 'Nothing steadies the rocket, and you set the thrust yourself all the way down to the Moon.'
    : !assisted
    ? id === 'falcon' ? 'Nothing steadies the rocket. You stop every turn yourself.' : 'Nothing steadies the rocket, and you hold the hover yourself with throttle and tilt.'
    : id === 'falcon' ? 'You light the landing burn, the rocket brakes. Let go of A and D to stop drifting.' : 'You light the landing burn, the rocket brakes and hovers. Let go of A and D to stop, hold S to lower it.') + (lengths.value === 'short' ? ' Short: skips the long waits.' : '')
  const stack = part === 'moon' || id === 'falcon' ? part : 'full' // with the lander or Dragon on top, or the usual ship
  if (state.id !== id || state.part !== stack || state.phase !== 'pad' || state.result) {
    state = onPad(id, stack, true)
    view.reset(state)
  }
}

/** Starts the chosen mission, or lets the autopilot fly it up to a phase and starts there. */
function play(phase?: string) {
  const { id, part, assisted, from, only } = choice()
  state = startOf(id, part, assisted, from, only)
  state.auto = auto
  if (phase) fly(state, (s) => phaseName(s) === phase)
  if (part === 'escape' && (state.phase === 'pad' || state.phase === 'ascent')) state.failAt = 4 + Math.random() * 110
  const phases = phasesOf(state)
  jump.replaceChildren(...(phases.length < 2 ? [] : phases).map((name) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = name
    return b
  }))
  letGo()
  engineKey = escapeKey = wasUrgent = false
  playing = true
  paused.close()
  $('menu').hidden = $('result').hidden = true
  $('hud').hidden = $('pads').hidden = false
  view.reset(state)
  if (crewed(state)) view.readyCabin(state)
  resetHud(state)
  sound.start()
  ;(document.activeElement as HTMLElement | null)?.blur()
}

/** Forgets every pressed key and button. */
function letGo() {
  held.clear()
  touches.clear()
  showTouches()
}

function showTouches() {
  const keys = [...touches.values()]
  for (const b of $('pads').querySelectorAll<HTMLElement>('[data-key]')) b.classList.toggle('down', keys.includes(b.dataset.key!))
}

const chasing = () => kids.ride ? !kids.quiet && /chase/i.test(kids.camera) : playing && /chase/i.test(camera())
const turning = () => chasing() || (playing && !kids.ride && camera() === 'Cabin') // dragging turns the camera
const cameras = (): CameraMode[] => CAMERAS.filter((c) => c === 'Docking view' ? state.phase === 'docking' : c !== 'Cabin' || (crewed(state) && state.result?.ok !== false))
const camera = () => cameras().includes(chosen) ? chosen : 'Onboard'
const nextCamera = () => { const all = cameras(); chosen = all[(all.indexOf(camera()) + 1) % all.length] }
const nextSpeed = () => { speeds.value = speeds.value === '8' ? '1' : String(Number(speeds.value) * 2) }

function toMenu() {
  playing = false
  paused.close()
  $('hud').hidden = $('result').hidden = true
  $('menu').hidden = false
  preview()
  setup.querySelector<HTMLElement>('.go')!.focus()
}

function setAuto(on: boolean) {
  auto = on
  state.auto = on && !(state.phase === 'landing' && state.on) // taking over a burn the player started: finish it the careful way
  letGo()
  engineKey = escapeKey = false
  $('auto').hidden = !on
}

function pause() {
  if (!playing || state.result || paused.open) return
  letGo()
  paused.showModal()
}

function showModel() {
  const name = new FormData(models).get('model') as string
  $('about').replaceChildren(...MODELS[name].about.flatMap(([term, text]) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd')
    dt.textContent = term
    dd.textContent = text
    return [dt, dd]
  }))
  hangar.show(name)
}

function look(open: boolean) {
  looking = open
  $('menu').hidden = open
  $('hangar').hidden = !open
  document.body.classList.toggle('looking', open)
  if (open) {
    showModel()
    models.querySelector<HTMLElement>(':checked')!.focus()
  } else {
    hangar.hide()
    $('look').focus()
  }
}

$('look').addEventListener('click', () => look(true))
$('kids-open').addEventListener('click', () => { $('menu').hidden = true; kids.ask() })
$('leave').addEventListener('click', () => look(false))
$('reset-view').addEventListener('click', () => hangar.reset())
models.addEventListener('change', showModel)
models.addEventListener('submit', (e) => e.preventDefault())
setup.addEventListener('submit', (e) => { e.preventDefault(); play() })
setup.addEventListener('change', preview)
$('resume').addEventListener('click', () => { paused.close(); sound.start() }) // iPads and phones stop the sound when you switch apps
$('retry-paused').addEventListener('click', () => play())
$('again').addEventListener('click', () => play())
jump.addEventListener('click', (e) => { if (e.target !== jump) play((e.target as Element).textContent!) })
$('quit').addEventListener('click', toMenu)
$('menu-button').addEventListener('click', toMenu)

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.code === 'KeyM' && !e.repeat) sound.setMuted(!sound.muted)
  const zoom = /^(Equal|NumpadAdd)$/.test(e.code) ? 1 / 1.15 : /^(Minus|NumpadSubtract)$/.test(e.code) ? 1.15 : 0
  if (zoom && chasing() && !e.ctrlKey && !e.metaKey) return view.zoom(zoom)
  if (kids.key(e)) return
  if (!e.repeat) typed = (typed + e.code.slice(-1)).slice(-4)
  if (typed === 'AUTO') {
    typed = ''
    return setAuto(!auto)
  }
  if (e.code === 'Space' && jump.contains(e.target as Node)) return // presses the focused phase button, not the engine
  if (looking && e.code === 'Escape') look(false)
  if (!playing) return
  if (e.code === 'KeyP' && !e.repeat) return paused.open ? paused.close() : pause()
  if (e.code === 'KeyR' && !e.repeat) return play()
  if (paused.open) return
  if (e.code === 'KeyC' && !e.repeat) nextCamera() // also after the flight ends
  if (e.code === 'KeyV' && !e.repeat) view.resetTurn()
  if (state.result) return
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
  if (e.repeat) return
  if (e.code === 'Space') engineKey = true
  if (e.code === 'KeyE') escapeKey = true
  if (e.code === 'KeyF') nextSpeed()
  held.add(e.code)
})
addEventListener('keyup', (e) => held.delete(e.code))
addEventListener('blur', () => { letGo(); pause(); kids.pause() })
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); kids.pause() } })

// Touch screens get buttons on the screen. They stand for the same keys.
function useTouch() {
  if (document.body.classList.contains('touch')) return
  document.body.classList.add('touch')
  preview()
}
addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') useTouch() }, true)
// Without a keyboard to type AUTO on: three quick taps on the flight title, and a tap on the label to stop
let taps: number[] = []
$('flight').addEventListener('click', (e) => {
  taps = [...taps, e.timeStamp].filter((t) => e.timeStamp - t < 1500)
  if (taps.length < 3) return
  taps = []
  setAuto(!auto)
})
$('auto').addEventListener('click', () => setAuto(false))
$('tap-speed').addEventListener('click', nextSpeed)
$('tap-camera').addEventListener('click', nextCamera)
$('tap-view').addEventListener('click', () => view.resetTurn())
// Drag the picture to turn the chase camera around the rocket, or the cabin's around the crew. Two fingers, or the wheel, zoom the chase camera
const canvas = $('view')
const fingers = new Map<number, { x: number; y: number }>()
const spread = () => { const [a, b] = [...fingers.values()]; return Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) }
canvas.addEventListener('pointerdown', (e) => {
  if (!turning() || fingers.size > 1 || e.button) return
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  canvas.setPointerCapture(e.pointerId)
})
canvas.addEventListener('pointermove', (e) => {
  const from = fingers.get(e.pointerId)
  if (!from || !turning()) return
  const before = fingers.size > 1 ? spread() : 0
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (before) return chasing() ? view.zoom(before / spread()) : undefined
  const full = (Math.PI * 2) / innerHeight
  view.turn((from.x - e.clientX) * full, (e.clientY - from.y) * full)
})
canvas.addEventListener('lostpointercapture', (e) => fingers.delete(e.pointerId))
canvas.addEventListener('wheel', (e) => {
  if (!chasing()) return
  e.preventDefault()
  view.zoom(Math.exp(Math.max(-150, Math.min(150, e.deltaY * (e.deltaMode ? 30 : 1))) * 0.0015))
}, { passive: false })
$('tap-pause').addEventListener('click', pause)
$('pads').addEventListener('contextmenu', (e) => e.preventDefault()) // a long press is just holding the button
$('pads').addEventListener('pointerdown', (e) => {
  const key = (e.target as Element).closest<HTMLElement>('[data-key]')?.dataset.key
  if (!key) return
  e.preventDefault()
  if (key === 'Space') engineKey = true
  if (key === 'KeyE') escapeKey = true
  touches.set(e.pointerId, key)
  showTouches()
})
addEventListener('pointermove', (e) => {
  // A thumb may slide from one arrow to the other. Slipping off a button keeps it held.
  const from = touches.get(e.pointerId)
  const once = ['Space', 'KeyE'] // pressed, not held
  if (!from || once.includes(from)) return
  const key = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-key]')?.dataset.key
  if (!key || key === from || once.includes(key)) return
  touches.set(e.pointerId, key)
  showTouches()
})
for (const end of ['pointerup', 'pointercancel'] as const)
  addEventListener(end, (e) => { if (touches.delete(e.pointerId)) showTouches() })

function readInput(): Input {
  if (auto) return pilot(state)
  const pressed = new Set([...held, ...touches.values()])
  const down = (...codes: string[]) => (codes.some((c) => pressed.has(c)) ? 1 : 0)
  return {
    steer: down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft'),
    throttle: down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown'),
    engine: engineKey,
    escape: escapeKey,
  }
}

function frame(now: number) {
  requestAnimationFrame(frame)
  const dt = Math.max(0, (now - last) / 1000)
  last = now
  let passed = 0
  const short = lengths.value === 'short'
  const warp = () => auto && !short && state.phase !== 'climb' ? 1 : timeWarp(state, short) // autopilot keeps to the chosen speed, but the climb takes six minutes
  if (playing && !paused.open && !state.result) {
    const separated = state.upper !== null
    const { sats, phase, id, trunk, chutes, broken } = state, placed = inPlace(state)
    // Faster means more ordinary frames, not longer ones, so flight and autopilot behave the same at any speed.
    for (let n = 0; n < Number(speeds.value) && !state.result; n++) {
      const time = Math.min(dt, 0.05) * warp() // a long stall slows the game instead of skipping it
      const steps = Math.ceil(time / DT)
      const input = readInput()
      engineKey = escapeKey = false
      for (let i = 0; i < steps && !state.result; i++) {
        step(state, input, time / steps)
        input.engine = input.escape = false
      }
      passed += time
    }
    if (state.sats < sats && phase === 'deploy') sound.deploy(inPlace(state) > placed)
    else if (state.upper && !separated || state.id !== id || state.trunk !== trunk || state.chutes > chutes) sound.clunk()
    if (state.broken && !broken) sound.explosion()
    if (state.id !== id) resetHud(state)
    if (state.phase !== phase && (state.phase !== 'descent' || phase === 'deorbit') && later(state)) cutTo(later(state)!)
    const cut = short ? skipQuiet(state) : 0 // seconds
    if (cut) cutTo(cut < 55 ? `${Math.round(cut / 10) * 10} seconds later` : cut < 90 ? 'A minute later' : `${Math.round(cut / 60)} minutes later`)
    const result = state.result as State['result'] // step() may have set it
    if (result) {
      if (result.ok) sound.success()
      else sound.explosion()
      showResult(state)
    }
  }
  if (kids.ride) {
    passed = kids.frame(dt)
    state = kids.ride.state
  }
  if (playing) {
    const urgent = updateHud(state, camera(), Number(speeds.value), warp()) && !state.result
    if (urgent && !wasUrgent) { sound.tone(880); sound.tone(1175, 0.12) }
    wasUrgent = urgent
  }
  sound.update((state.result ? view.burn : state.power) * (kids.ride ? 0.4 : 1), Math.sqrt(state.engines || 0.5), airAt(state) / 1.225, state.result ? 0 : dynamicPressure(state), kids.ride ? kids.quiet : !playing || paused.open)
  $('escape-key').hidden = $('escape-hint').hidden = !canEscape(state)
  document.body.classList.toggle('turning', turning())
  $('tap-view').hidden = !turning() || !view.turned
  jump.hidden = !auto || !playing || !jump.firstChild
  document.body.classList.toggle('piloted', auto && playing && !state.result)
  for (const b of jump.children) {
    const now = String(!jump.hidden && b.textContent === phaseName(state))
    if (now === 'true' && b.ariaCurrent !== now) b.scrollIntoView({ block: 'nearest', inline: 'center' }) // phones show the phases in one row that scrolls
    b.ariaCurrent = now
  }
  if (looking) view.renderHangar(hangar, dt)
  else view.render(state, dt, passed, kids.ride ? kids.camera : playing ? camera() : 'Menu')
}

if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch')
preview()
view.reset(state)
let last = performance.now()
requestAnimationFrame(frame)

if (import.meta.env.DEV)
  Object.assign(window, { game: { view, hangar, kids, get state() { return state }, set auto(on: boolean) { setAuto(on) }, set camera(i: number) { chosen = CAMERAS[i] }, skip: (until: (s: State) => boolean) => fly(state, until) } })
