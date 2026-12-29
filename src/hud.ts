import { guide } from './guidance.ts'
import { engineLayout } from './rockets.ts'
import { closing, fromDepot, inLowOrbit, LOW, MOON_TOLERANCE, orbitOf, portOf } from './moon.ts'
import { baseY, CLIMB_PROP, legOf, LEGS, inPlace, missLimit, ORBIT_SPEED, SATS, returning, speed, type Leg, type State } from './sim.ts'
import { COAST_X, VEHICLES } from './vehicles.ts'

export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T

export const LEG_NAMES: Record<Leg, string> = {
  ascent: 'Ascent', boostback: 'Boostback', descent: 'Descent', landing: 'Landing', climb: 'Climb to orbit',
  satellites: 'Satellite release', deorbit: 'Deorbit burn', entry: 'Re-entry', flop: 'Belly flop',
  refuel: 'Refuelling', tli: 'Moon burn', capture: 'Lunar orbit burn', braking: 'Braking burn', touchdown: 'Moon landing',
  docking: 'Docking', retro: 'Deorbit burn', reentry: 'Re-entry', splashdown: 'Splashdown',
}
const PAD = 'On the pad', STAGING = 'Stage separation', ORBIT = 'In orbit', ESCAPE = 'Escape'

export const phaseName = (s: State) =>
  s.phase === 'pad' ? PAD : s.phase === 'staging' ? STAGING : s.phase === 'orbit' ? ORBIT : s.phase === 'escape' ? ESCAPE : LEG_NAMES[legOf(s)]

/** The names of the phases a flight goes through, in order. */
export function phasesOf({ part, from, only }: State) {
  const legs = only ? [from] : LEGS[part].slice(LEGS[part].indexOf(from))
  return legs.flatMap((leg) => leg === 'ascent' ? [PAD, LEG_NAMES.ascent, part === 'escape' ? ESCAPE : STAGING] : leg === 'satellites' ? [ORBIT, LEG_NAMES.satellites] : LEG_NAMES[leg])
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
  .replace('Press Space', `Tap ${$('main-key').textContent}`).replace('Press E ', 'Tap Escape ').replace('A and D', '← and →').replace(/\b(Hold|hold) S\b/, '$1 ↓').replace(/\b(Hold|hold) W\b/, '$1 ↑').replace('Hold A', 'Hold ←').replace('Hold D', 'Hold →')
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
  const slim = VEHICLES[s.id].radius < 3, size = slim ? 1.9 : 4.7
  const svg = $('engines')
  svg.setAttribute('viewBox', `${-size} ${-size} ${size * 2} ${size * 2}`)
  svg.replaceChildren(...layout.map(([x, y]) => {
    const c = document.createElementNS(SVG, 'circle')
    c.setAttribute('cx', String(x))
    c.setAttribute('cy', String(y))
    c.setAttribute('r', slim ? '.42' : '.5')
    c.setAttribute('stroke-width', String(size / 60))
    return c
  }))
  $('reserve').style.left = `${(100 * VEHICLES[s.id].reserve) / VEHICLES[s.id].prop}%`
}

/** Returns true while the cue asks for a key press. */
export function updateHud(s: State, camera: string, speedUp: number, warp: number): boolean {
  const v = VEHICLES[s.id]
  const g = guide(s)
  const height = baseY(s) - (returning(s) ? v.target.y : v.launchBase)
  const home = returning(s)

  text('phase', phaseName(s))
  const days = Math.floor(s.t / 86_400), hours = Math.floor(s.t / 3600) % 24
  text('clock', days || hours > 9 ? `T+${days ? `${days} d ` : ''}${hours} h ${Math.floor(s.t / 60) % 60} min` : `T+${Math.floor(s.t / 60)}:${String(Math.floor(s.t % 60)).padStart(2, '0')}`)
  text('warp', warp * speedUp > 1 ? `${warp * speedUp}x speed` : '')
  text('camera', camera)
  $('crosshair').toggleAttribute('hidden', camera !== 'Docking view' || s.result !== null)
  $('crosshair').classList.toggle('good', s.phase === 'docking' && (s.docked > 0 || Math.abs(fromDepot(s).off) <= portOf(s).wide))
  text('speed-up', `${speedUp}x`)
  text('main-key', s.phase === 'orbit' ? 'Door' : s.phase === 'deploy' ? 'Release' : s.phase === 'retro' && s.trunk ? 'Trunk' : s.phase === 'splashdown' ? 'Chutes' : 'Engine')
  text('cue', s.result ? '' : forTouch(g.cue))
  $('cue').classList.toggle('urgent', g.urgent)

  text('speed', Math.round(speed(s) * 3.6).toLocaleString('en'))
  const km = Math.abs(height) >= 10_000
  text('altitude', km ? (height / 1000).toFixed(1) : Math.max(0, Math.round(height)).toLocaleString('en'))
  text('altitude-unit', km ? 'km' : home ? (s.id === 'falcon' ? 'm to pad' : s.id === 'ship' || s.id === 'starship' ? 'm to arms' : 'm') : 'm')
  const nearing = s.phase === 'refuel' || s.phase === 'docking' ? closing(s).toward : null // m/s toward the tanker or the station
  text('sink-label', nearing !== null ? (nearing < -0.05 ? 'Backing off' : 'Closing in') : s.vy < 0 ? 'Falling' : 'Climbing')
  const rate = Math.abs(nearing ?? s.vy)
  text('sink', rate.toFixed(rate < 20 ? 1 : 0))
  const close = (s.phase === 'landing' || s.phase === 'touchdown' || s.phase === 'splashdown') && height < 150
  const docking = nearing !== null && s.docked === 0 && fromDepot(s).gap < 40
  $('sink-box').classList.toggle('good', close ? -s.vy <= v.limits.sink : docking && nearing <= portOf(s).speed)
  $('sink-box').classList.toggle('bad', close ? -s.vy > v.limits.sink + height * 0.4 : docking && nearing > portOf(s).speed + fromDepot(s).gap * 0.1)

  turn('needle', s.tilt)
  turn('want', g.tilt)
  $('drift').style.display = speed(s) > 1 ? '' : 'none'
  turn('drift', Math.atan2(s.vx, s.vy))
  text('tilt', `${Math.round(s.tilt * degrees)}°`)
  $('flame').style.transform = `scaleY(${s.result ? 0 : s.power})`

  const loaded = s.phase === 'orbit' || s.phase === 'deploy'
  $('target-box').style.visibility = home ? 'visible' : 'hidden'
  const climb = s.phase === 'climb'
  const burn = s.phase === 'tli' || s.phase === 'capture'
  $('target-box').classList.toggle('count', loaded || climb || nearing !== null || s.escaped)
  text('target-label', loaded ? 'Satellites' : climb ? 'Orbital speed' : nearing !== null ? (s.id === 'dragon' ? 'Space station' : 'Tanker') : s.phase === 'tli' ? 'Path at the Moon' : burn ? 'Lunar orbit' : 'Landing point')
  text('west', burn ? 'Too slow' : 'West')
  text('goal-name', s.phase === 'tli' ? 'Moon' : burn ? 'Orbit' : s.id === 'falcon' ? 'Pad' : s.id === 'hls' ? 'Site' : s.id === 'dragon' ? 'Target' : 'Tower arms')
  text('east', burn ? 'Too fast' : 'East')
  if (climb) {
    text('miss', `${Math.floor((100 * s.vx) / ORBIT_SPEED)}% reached`)
    $('miss').classList.remove('good')
  } else if (loaded) {
    text('miss', [`${inPlace(s)} of ${SATS} in orbit`, s.burned && `${s.burned}\u00a0down`, s.gone && `${s.gone}\u00a0away`, s.lost && `${s.lost}\u00a0lost`].filter(Boolean).join(', '))
    $('miss').classList.toggle('good', inPlace(s) > 0 && inPlace(s) === SATS - s.sats)
  } else if (nearing !== null) {
    const { gap, off } = fromDepot(s)
    const level = Math.abs(off) <= portOf(s).wide
    text('miss', s.docked > 0 ? 'Docked' : `${Math.max(0, gap).toFixed(gap < 10 ? 1 : 0)} m away, ${level ? (s.id === 'hls' ? 'lined up' : 'level') : `${Math.abs(off).toFixed(0)} m ${s.id === 'hls' ? (off < 0 ? 'behind' : 'ahead') : off < 0 ? 'too low' : 'too high'}`}`)
    $('miss').classList.toggle('good', s.docked > 0 || level)
  } else if (burn) {
    const off = s.impact, far = Math.abs(off)
    const { low, high } = orbitOf(s)
    const on = s.phase === 'tli' ? far < MOON_TOLERANCE : inLowOrbit(s)
    text('miss', on ? 'On target'
      : s.phase === 'tli' ? `${Math.round(far / 1000).toLocaleString('en')} km ${off < 0 ? 'short' : 'too far'}`
      : high === Infinity ? 'Flying past the Moon' : low > LOW ? `Low point ${(low / 1000).toFixed(0)} km` : low > 0 ? `Low point only ${(low / 1000).toFixed(1)} km` : 'Path hits the Moon')
    $('miss').classList.toggle('good', on)
    $('impact').style.left = `${50 + 50 * Math.sign(off) * Math.min(1, (far / 4e7) ** 0.3)}%`
  } else if (s.escaped) {
    const sea = s.impact > COAST_X
    text('miss', sea ? 'At sea' : 'On land')
    $('miss').classList.toggle('good', sea)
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
  $('fuel-bar').style.transform = `scaleX(${Math.min(1, s.prop / (climb && s.id !== 'upper' ? CLIMB_PROP : v.prop))})`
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
