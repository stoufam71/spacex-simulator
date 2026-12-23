import { Sound } from './audio.ts'
import { fly, pilot, startOf } from './guidance.ts'
import { Hangar, MODELS } from './hangar.ts'
import { $, resetHud, showResult, updateHud } from './hud.ts'
import { airDensity, DT, dynamicPressure, onPad, step, timeWarp, type Input, type Part, type State } from './sim.ts'
import type { VehicleId } from './vehicles.ts'
import { CAMERAS, View } from './view.ts'

const view = new View($<HTMLCanvasElement>('view'))
const hangar = new Hangar($<HTMLCanvasElement>('view'), $('hangar'), view.reflections)
const sound = new Sound()
const setup = $<HTMLFormElement>('setup')
const models = $<HTMLFormElement>('models')
const paused = $<HTMLDialogElement>('paused')
const speeds = setup.elements.namedItem('speed') as RadioNodeList // the menu choice is the only copy of the game speed
const held = new Set<string>()

let playing = false
let looking = false // the rocket viewer is open
let camera = 0
let engineKey = false
let wasUrgent = false
let state: State = onPad('falcon', 'full', true)
let auto = false // easter egg: type AUTO anywhere and the scripted pilot flies
let typed = ''

function choice() {
  const form = new FormData(setup)
  const part = form.get('part') as Part
  return { id: part === 'return' ? 'ship' : form.get('id') as VehicleId, part, assisted: form.get('mode') === 'assisted' }
}

function preview() {
  const falcon = new FormData(setup).get('id') === 'falcon'
  $('return').hidden = falcon
  if (falcon && choice().part === 'return') setup.querySelector<HTMLInputElement>('[value=full]')!.checked = true
  const { assisted } = choice()
  const id = falcon ? 'falcon' : 'starship' // the ship returns from space, so the menu shows the full stack
  $('mode-note').textContent = !assisted
    ? id === 'falcon' ? 'Nothing steadies the rocket. You stop every turn yourself.' : 'Nothing steadies the rocket, and you hold the hover yourself with throttle and tilt.'
    : id === 'falcon' ? 'You light the landing burn, the rocket brakes. Let go of A and D to stop drifting.' : 'You light the landing burn, the rocket brakes and hovers. Let go of A and D to stop, hold S to lower it.'
  if (state.id !== id || state.phase !== 'pad' || state.result) {
    state = onPad(id, 'full', true)
    view.reset(state)
  }
}

function play() {
  const { id, part, assisted } = choice()
  state = startOf(id, part, assisted)
  held.clear()
  engineKey = wasUrgent = false
  playing = true
  paused.close()
  $('menu').hidden = $('result').hidden = true
  $('hud').hidden = false
  view.reset(state)
  resetHud(state)
  sound.start()
  ;(document.activeElement as HTMLElement | null)?.blur()
}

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
  held.clear()
  engineKey = false
  $('auto').hidden = !on
}

function pause() {
  if (playing && !state.result && !paused.open) paused.showModal()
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
$('leave').addEventListener('click', () => look(false))
$('reset-view').addEventListener('click', () => hangar.reset())
models.addEventListener('change', showModel)
models.addEventListener('submit', (e) => e.preventDefault())
setup.addEventListener('submit', (e) => { e.preventDefault(); play() })
setup.addEventListener('change', preview)
$('resume').addEventListener('click', () => paused.close())
$('retry-paused').addEventListener('click', play)
$('again').addEventListener('click', play)
$('quit').addEventListener('click', toMenu)
$('menu-button').addEventListener('click', toMenu)

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.code === 'KeyM' && !e.repeat) sound.setMuted(!sound.muted)
  if (!e.repeat) typed = (typed + e.code.slice(-1)).slice(-4)
  if (typed === 'AUTO') {
    typed = ''
    return setAuto(!auto)
  }
  if (looking && e.code === 'Escape') look(false)
  if (!playing) return
  if (e.code === 'KeyP' && !e.repeat) return paused.open ? paused.close() : pause()
  if (e.code === 'KeyR' && !e.repeat) return play()
  if (paused.open) return
  if (e.code === 'KeyC' && !e.repeat) camera = (camera + 1) % CAMERAS.length // also after the flight ends
  if (state.result) return
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
  if (e.repeat) return
  if (e.code === 'Space') engineKey = true
  if (e.code === 'KeyF') speeds.value = speeds.value === '8' ? '1' : String(Number(speeds.value) * 2)
  held.add(e.code)
})
addEventListener('keyup', (e) => held.delete(e.code))
addEventListener('blur', () => { held.clear(); pause() })
document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })

function readInput(): Input {
  if (auto) return pilot(state)
  const down = (...codes: string[]) => (codes.some((c) => held.has(c)) ? 1 : 0)
  return {
    steer: down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft'),
    throttle: down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown'),
    engine: engineKey,
  }
}

function frame(now: number) {
  requestAnimationFrame(frame)
  const dt = Math.max(0, (now - last) / 1000)
  last = now
  let passed = 0
  const warp = () => auto ? 1 : timeWarp(state) // autopilot keeps to the chosen speed
  if (playing && !paused.open && !state.result) {
    const separated = state.upper !== null
    // Faster means more ordinary frames, not longer ones, so flight and autopilot behave the same at any speed.
    for (let n = 0; n < Number(speeds.value) && !state.result; n++) {
      const time = Math.min(dt, 0.05) * warp() // a long stall slows the game instead of skipping it
      const steps = Math.ceil(time / DT)
      const input = readInput()
      engineKey = false
      for (let i = 0; i < steps && !state.result; i++) {
        step(state, input, time / steps)
        input.engine = false
      }
      passed += time
    }
    if (state.upper && !separated) sound.clunk()
    const result = state.result as State['result'] // step() may have set it
    if (result) {
      if (result.ok) sound.success()
      else sound.explosion()
      showResult(state)
    }
  }
  if (playing) {
    const urgent = updateHud(state, CAMERAS[camera], Number(speeds.value), warp()) && !state.result
    if (urgent && !wasUrgent) { sound.tone(880); sound.tone(1175, 0.12) }
    wasUrgent = urgent
  }
  sound.update(state.power, Math.sqrt(state.engines), airDensity(state.y) / 1.225, dynamicPressure(state), !playing || paused.open || state.result !== null)
  if (looking) view.renderHangar(hangar, dt)
  else view.render(state, dt, passed, playing ? CAMERAS[camera] : 'Menu')
}

preview()
view.reset(state)
let last = performance.now()
requestAnimationFrame(frame)

if (import.meta.env.DEV)
  Object.assign(window, { game: { view, hangar, get state() { return state }, set auto(on: boolean) { setAuto(on) }, set camera(i: number) { camera = i }, skip: (until: (s: State) => boolean) => fly(state, until) } })
