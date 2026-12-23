import { guide } from './guidance.ts'
import { engineLayout } from './rockets.ts'
import { baseY, CLIMB_PROP, missLimit, ORBIT_SPEED, PAIRS, returning, speed, type Part, type State } from './sim.ts'
import { VEHICLES } from './vehicles.ts'

export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T

const PHASES = { pad: 'On the pad', ascent: 'Ascent', staging: 'Stage separation', boostback: 'Boostback', descent: 'Descent', landing: 'Landing', orbit: 'In orbit', deploy: 'Satellite release', deorbit: 'Deorbit burn', climb: 'Climb to orbit' }

export const phaseName = (s: State) =>
  s.id === 'ship' && s.phase === 'descent' ? (s.y > 20_000 ? 'Re-entry' : 'Belly flop') : PHASES[s.phase]

/** The names of the phases a mission goes through, in order. */
export function phasesOf(part: Part) {
  const all = Object.values(PHASES).slice(0, 6)
  const space = [PHASES.orbit, PHASES.deploy, PHASES.deorbit]
  const home = ['Re-entry', 'Belly flop', PHASES.landing]
  return part === 'full' ? all
    : part === 'ascent' ? all.slice(0, 3)
    : part === 'boostback' ? [PHASES.boostback]
    : part === 'descent' ? [PHASES.descent, PHASES.landing]
    : part === 'final' ? [PHASES.landing]
    : part === 'deploy' ? [...space, ...home]
    : part === 'launch' ? [...all.slice(0, 3), PHASES.climb, ...space.slice(1), ...home] // it arrives lined up, so 'In orbit' is over at once
    : home
}
const SVG = 'http://www.w3.org/2000/svg'
const degrees = 180 / Math.PI

const cache = new Map<string, string>()
/** Only touches the page when the text changed. */
function text(id: string, value: string) {
  if (cache.get(id) === value) return
  cache.set(id, value)
  $(id).textContent = value
}
/** Names the on-screen buttons instead of the keys on a touch screen. */
export const forTouch = (hint: string) => !document.body.classList.contains('touch') ? hint : hint
  .replace('Press Space', `Tap ${$('main-key').textContent}`).replace('A and D', '← and →').replace(/\b(Hold|hold) S\b/, '$1 ↓').replace('Hold A', 'Hold ←').replace('Hold D', 'Hold →')
const turn = (id: string, radians: number) => $(id).setAttribute('transform', `rotate(${(radians * degrees).toFixed(1)})`)

for (let a = 0; a < 360; a += 30) {
  const line = document.createElementNS(SVG, 'line')
  line.setAttribute('y1', '-54')
  line.setAttribute('y2', a % 90 ? '-50' : '-46')
  line.setAttribute('transform', `rotate(${a})`)
  $('ticks').append(line)
}

export function resetHud(s: State) {
  const layout = engineLayout(s.id)
  const size = s.id === 'falcon' ? 1.9 : 4.7
  const svg = $('engines')
  svg.setAttribute('viewBox', `${-size} ${-size} ${size * 2} ${size * 2}`)
  svg.replaceChildren(...layout.map(([x, y]) => {
    const c = document.createElementNS(SVG, 'circle')
    c.setAttribute('cx', String(x))
    c.setAttribute('cy', String(y))
    c.setAttribute('r', s.id === 'falcon' ? '.42' : '.5')
    c.setAttribute('stroke-width', String(size / 60))
    return c
  }))
  $('reserve').style.left = `${(100 * VEHICLES[s.id].reserve) / VEHICLES[s.id].prop}%`
  text('goal-name', s.id === 'falcon' ? 'Pad' : 'Tower arms')
}

/** Returns true while the cue asks for a key press. */
export function updateHud(s: State, camera: string, speedUp: number, warp: number): boolean {
  const v = VEHICLES[s.id]
  const g = guide(s)
  const height = baseY(s) - (returning(s) ? v.target.y : v.launchBase)
  const home = returning(s)

  text('phase', phaseName(s))
  text('clock', `T+${Math.floor(s.t / 60)}:${String(Math.floor(s.t % 60)).padStart(2, '0')}`)
  text('warp', warp * speedUp > 1 ? `${warp * speedUp}x speed` : '')
  text('camera', camera)
  text('speed-up', `${speedUp}x`)
  text('main-key', s.phase === 'orbit' ? 'Door' : s.phase === 'deploy' ? 'Release' : 'Engine')
  text('cue', s.result ? '' : forTouch(g.cue))
  $('cue').classList.toggle('urgent', g.urgent)

  text('speed', Math.round(speed(s) * 3.6).toLocaleString('en'))
  const km = Math.abs(height) >= 10_000
  text('altitude', km ? (height / 1000).toFixed(1) : Math.max(0, Math.round(height)).toLocaleString('en'))
  text('altitude-unit', km ? 'km' : home ? (s.id === 'falcon' ? 'm to pad' : 'm to arms') : 'm')
  text('sink-label', s.vy < 0 ? 'Falling' : 'Climbing')
  text('sink', Math.abs(s.vy).toFixed(Math.abs(s.vy) < 20 ? 1 : 0))
  const close = s.phase === 'landing' && height < 150
  $('sink-box').classList.toggle('good', close && -s.vy <= v.limits.sink)
  $('sink-box').classList.toggle('bad', close && -s.vy > v.limits.sink + height * 0.4)

  turn('needle', s.tilt)
  turn('want', g.tilt)
  $('drift').style.display = speed(s) > 1 ? '' : 'none'
  turn('drift', Math.atan2(s.vx, s.vy))
  text('tilt', `${Math.round(s.tilt * degrees)}°`)
  $('flame').style.transform = `scaleY(${s.result ? 0 : s.power})`

  const loaded = s.phase === 'orbit' || s.phase === 'deploy'
  $('target-box').style.visibility = home ? 'visible' : 'hidden'
  const climb = s.phase === 'climb'
  $('target-box').classList.toggle('count', loaded || climb)
  text('target-label', loaded ? 'Satellites' : climb ? 'Orbital speed' : 'Landing point')
  if (climb) {
    text('miss', `${Math.floor((100 * s.vx) / ORBIT_SPEED)}% reached`)
    $('miss').classList.remove('good')
  } else if (loaded) {
    text('miss', `${2 * (PAIRS - s.pairs - s.lost)} of ${2 * PAIRS} released${s.lost ? `, ${2 * s.lost} lost` : ''}`)
    $('miss').classList.toggle('good', s.pairs < PAIRS && !s.lost)
  } else if (home) {
    const miss = s.impact - v.target.x
    const far = Math.abs(miss)
    const side = miss > 0 ? 'east' : 'west'
    const on = far < missLimit(s)
    text('miss', on ? 'On target' : far > 2000 ? `${(far / 1000).toFixed(1)} km too far ${side}` : `${Math.round(far)} m too far ${side}`)
    $('miss').classList.toggle('good', on)
    // Square-root-like scale: fine near the target, still shows hundreds of kilometres.
    $('impact').style.left = `${50 + 50 * Math.sign(miss) * Math.min(1, (far / 400_000) ** 0.3)}%`
  }

  ;[...$('engines').children].forEach((c, i) => c.classList.toggle('on', !s.result && s.power > 0.05 && i < s.engines))
  text('throttle', s.on ? `${Math.round(s.throttle * 100)}%` : 'Off')
  $('throttle-bar').style.transform = `scaleX(${s.result ? 0 : s.power})`
  text('fuel', `${(s.prop / 1000).toFixed(s.prop < 100_000 ? 1 : 0)} t`)
  $('fuel-bar').style.transform = `scaleX(${Math.min(1, s.prop / (climb ? CLIMB_PROP : v.prop))})`
  $('reserve').style.visibility = home ? 'hidden' : 'visible'
  $('stress-bar').style.transform = `scaleX(${Math.min(1, s.stress)})`
  $('stress-bar').parentElement!.classList.toggle('high', s.stress > 0.7)
  return g.urgent
}

export function showResult(s: State) {
  const r = s.result!
  const box = $('result')
  box.hidden = false
  $('pads').hidden = true
  box.className = r.ok ? 'ok' : 'lost'
  $('result-title').textContent = r.title
  $('result-reason').textContent = r.reason
  $('score').hidden = $('lines').hidden = !r.ok
  $('score-value').textContent = String(r.score)
  $('lines').replaceChildren(...r.lines.flatMap((l) => {
    const name = document.createElement('dt')
    name.textContent = l.label
    const value = document.createElement('dd')
    value.textContent = l.value
    const bar = document.createElement('dd')
    bar.className = 'bar'
    bar.style.margin = '0'
    const fill = document.createElement('i')
    fill.style.transform = `scaleX(${l.points})`
    bar.append(fill)
    return [name, value, bar]
  }))
}
