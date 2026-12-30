// Draws a flight state. Reads the simulation, never changes it.
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { PICTURE } from './screens.ts'
import { Debris, Gas, Nozzles, Plasma, Plume, Satellites, Smoke, Wake } from './effects.ts'
import { buildCabin } from './cabin.ts'
import { brakeNozzles, buildStation, drift, escapeNozzles, turnStation } from './capsule.ts'
import { ON_TOP } from './dragon.ts'
import type { Hangar } from './hangar.ts'
import { $ } from './hud.ts'
import { buildStruts, buildTanker, pushers, smallNozzles } from './lander.ts'
import { fromDepot, MOON_SPEED, onSmall, TANKER } from './moon.ts'
import { LOW_SUN, moonShader } from './moonScene.ts'
import { buildRocket, engineLayout, HINGE, MOUTH, SLOT, turners, WIND_DOWN, type Rocket, type Top } from './rockets.ts'
import { airAt, atMoon, baseX, baseY, dynamicPressure, fullThrust, ORBIT_SPEED, pastOrbit, returning, speed, upperBase, upperPower, type State } from './sim.ts'
import { castShadows } from './shadows.ts'
import { buildSite, type Site } from './sites.ts'
import { noiseTexture, Sky, SUN } from './sky.ts'
import { VEHICLES, type VehicleId } from './vehicles.ts'

const LOWEST = -1, HIGHEST = 1.45 // how far the chase camera can go below and above the rocket, radians
const CLOSEST = 0.6 // of the framed length: how near the chase camera may come
export const CAMERAS = ['Chase', 'Steady chase', 'Ground', 'Steady ground', 'Onboard', 'Cabin', 'Docking view'] as const // Cabin is only for a crew, the last one only for docking
export type CameraMode = (typeof CAMERAS)[number] | 'Menu' | 'Kids chase' | 'Steady kids chase'

const clamp = THREE.MathUtils.clamp
type ModelId = VehicleId | `${VehicleId}-${Top}`
const modelOf = (s: State, id = s.id): ModelId =>
  id === 'starship' && s.part === 'moon' ? 'starship-moon' : id === 'ship' || id === 'hls' || id === 'starship' || s.part === 'full' ? id : `${id}-${s.part === 'cargo' ? 'cargo' : 'crew'}`
/** How much of the scene the camera frames around Dragon, metres. */
const roomFor = (s: State) => (s.result?.ok ? 16 : s.chutes === 2 ? 62 : s.chutes === 1 ? 30 : 14)
/** The start of a phase that happens somewhere else, some time later. */
const newScene = (s: State) => (pastOrbit(s) && s.phase !== 'touchdown') || s.phase === 'docking' || s.phase === 'retro' || (s.phase === 'reentry' && !s.escaped)
/** How far the Moon burn has come, 0 to 1. */
const leaving = (s: State) => (s.phase === 'tli' ? clamp((s.vx - ORBIT_SPEED) / (MOON_SPEED - ORBIT_SPEED), 0, 1) : 0)
const SUNLIGHT = new THREE.Color(0xfff0dc), MOONLIGHT = new THREE.Color(0xfffaf2)
const AIR = [new THREE.Color(0xa9c8f0), new THREE.Color(0x5c5444)], MOONDUST = [new THREE.Color(0x05060a), new THREE.Color(0x8d8880)] // light from above and below
/** The Cabin camera's place, what it looks at and its roll, in the capsule's own axes: over the right shoulder of the crew, or turned around them. In front it slips between the crew and the console. */
function insideView(across: number, up: number) {
  const a = across - 2.482, z = Math.cos(a), b = across + 0.197
  const front = THREE.MathUtils.smoothstep(z, -0.5, 0.4)
  return {
    eye: new THREE.Vector3(1.012 * Math.sin(a), 1.8 - 0.2 * front + up * (1 - 0.9 * front), 1.012 * (z < 0 ? z : z / (1 + 4 * z))),
    look: new THREE.Vector3(0.51 * Math.sin(b), 1.5 - 0.3 * front, 0.51 * Math.cos(b)),
    roll: 0.362 * (1 - front),
  }
}
/** Puts a camera in Dragon's nose, looking ahead. */
function lookAhead(camera: THREE.Camera, s: State) {
  const nose = 1.1 // metres ahead of the middle: inside the capsule
  camera.position.set(s.x + Math.sin(s.tilt) * nose, s.y + Math.cos(s.tilt) * nose, 0)
  camera.up.set(-Math.cos(s.tilt), Math.sin(s.tilt), 0)
  camera.lookAt(s.x + Math.sin(s.tilt) * 100, s.y + Math.cos(s.tilt) * 100, 0)
}
const OVER = 6.4 // the camera looks this far below the middle of what it frames around Dragon, so the capsule is centred when nothing hangs above it
const calm = matchMedia('(prefers-reduced-motion: reduce)')

export class View {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private across = 0 // how far the player has turned the chase camera
  private up = 0
  private homing = true
  private zoomed = 1 // how much farther than usual the player has moved the chase camera
  private camera = new THREE.PerspectiveCamera(40, 1, 1, 120_000)
  private composer: EffectComposer
  private pass = new RenderPass(this.scene, this.camera)
  private bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.07, 0.1, 1.3) // small and tight, so the flame doesn't wash over the hull
  private cabin: ReturnType<typeof buildCabin> | null = null // built when first looked into
  private inside = new THREE.PerspectiveCamera(40, 1, 0.05, 10)
  private nose = new THREE.PerspectiveCamera(50, PICTURE.w / PICTURE.h, 1.1, 120_000) // the docking camera, for the screen in the cabin
  private film = new THREE.WebGLRenderTarget(PICTURE.w * 1.5, PICTURE.h * 1.5, { type: THREE.HalfFloatType, samples: 2, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  private filmed = false // in the last frame. Every other one is enough
  private insidePass = new RenderPass(new THREE.Scene(), this.inside)
  private noise = noiseTexture()
  private wind = new THREE.Vector3()
  private sky = new Sky(this.noise)
  /** The landing spot on the Moon in the rides for ages 8 and up. */
  readonly spot = new THREE.Mesh(new THREE.RingGeometry(10.6, 12, 64).rotateX(-Math.PI / 2).translate(0, 0.25, 0), new THREE.MeshBasicMaterial({ color: 0xffc42e }))
  private moonSky = new Sky(this.noise, moonShader, LOW_SUN)
  private sun = new THREE.DirectionalLight(SUNLIGHT, 3.4)
  private fill = new THREE.HemisphereLight(AIR[0], AIR[1], 0.9)
  private fire = new THREE.PointLight(0xffa050, 0, 900, 1) // slower falloff than real light: the flame is long, not a point
  private smoke = new Smoke(this.noise)
  private debris = new Debris()
  private satellites = new Satellites()
  private tanker: { ship: THREE.Group; struts: ReturnType<typeof buildStruts> } | null = null
  private small = new Nozzles(this.noise, smallNozzles(VEHICLES.hls.radius), 9, new THREE.Color(2.2, 1.5, 1.9))
  private thrusters = Object.entries(pushers(VEHICLES.hls.radius)).map(([way, places]) => ({ way, jets: new Gas(this.noise, places, 9, MOUTH.hls, 0.9) }))
  private station: THREE.Group | null = null
  private phase: State['phase'] = 'pad'
  private resumed = -Infinity // changes when a short flight cuts a quiet stretch
  private models = new Map<ModelId, { rocket: Rocket; site: Site; plume: Plume; upperPlume: Plume; turn: Gas[]; plasma: Plasma; wake: Wake; capsule?: { escape: Nozzles; brake: Gas; drift: { way: string; jets: Gas }[] } }>()
  private flash = 0
  private shake = 0
  private time = 0
  private emit = 0
  private close = 0
  burn = 0 // flames, their width and the upper stage's flame, smoothed so nothing pops
  private spread = 1
  private upperBurn = 0
  private frame = 0 // the length the camera frames, and how far below its middle it looks
  private drop = 0
  private above = 1 // share of the window left over the menu, flight display or score
  private offset = new THREE.Vector3(0, 0, 200)
  private lastMode: CameraMode | null = null
  private glance = { across: 0, up: 0, homing: false } // how far the player has turned the Cabin camera, radians, and raised it, metres
  private shown: ModelId = 'falcon' // the model the flight uses now
  private dropped: { group: THREE.Group; tilt: number; age: number; back: number; ref: number; push: number } | null = null // the booster the ship left behind
  private failed: { rocket: Rocket; state: State; age: number } | null = null // the rocket Dragon escaped from
  private shift = 0 // metres the camera still lags along the hull after that
  private ended = false
  private vent = 0
  private scale = Math.min(devicePixelRatio, 1.5)
  private slow = 0
  private frames = 0

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' })
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.95
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap

    castShadows(this.sun, this.camera)
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.15
    this.scene.add(this.sky.mesh, this.moonSky.mesh, this.sun, this.sun.target, this.fill, this.fire, this.smoke.mesh, this.debris.mesh, this.satellites.group, this.spot)
    this.spot.visible = false
    this.spot.add(new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 220, 48, 1, true).translate(0, 110, 0), // light above it, to see from higher up
      new THREE.MeshBasicMaterial({ color: 0xffc42e, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide })))
    this.scene.environment = this.environment()

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 })
    this.composer = new EffectComposer(this.renderer, target)
    this.composer.addPass(this.pass)
    this.insidePass.clear = false // drawn over the view outside
    this.insidePass.clearDepth = true
    this.composer.addPass(this.insidePass)
    // One overbright pixel would light up the whole screen for a frame once the glow spreads it, so leave those out
    const bright = this.bloom.materialHighPassFilter
    bright.fragmentShader = bright.fragmentShader.replace(/(vec4 texel = [^;]+;)/, '$1\n float sum = texel.r + texel.g + texel.b;\n if (!(sum >= 0.0 && sum < 3000.0)) texel = vec4(0.0);')
    const size = this.bloom.setSize.bind(this.bloom)
    this.bloom.setSize = (w, h) => size(w / 2, h / 2) // a blur needs no detail
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())
    this.resize()
    addEventListener('resize', () => this.resize())
  }

  get resolution() { return this.scale }
  get reflections() { return this.scene.environment }

  /** Draws the rocket viewer instead of the flight. */
  renderHangar(hangar: Hangar, dt: number) {
    this.adapt(dt)
    hangar.update(dt)
    this.pass.scene = hangar.scene
    this.pass.camera = hangar.camera
    this.insidePass.enabled = false
    this.bloom.enabled = false // no fire here, it would only smear the sun's reflection
    this.composer.render(dt)
    this.pass.scene = this.scene
    this.pass.camera = this.camera
    this.bloom.enabled = true
  }

  /** What the metal reflects: sky above, bright horizon, ground below. */
  private environment() {
    const scene = new THREE.Scene()
    scene.add(new THREE.Mesh(
      new THREE.SphereGeometry(10, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: { uSun: { value: SUN } },
        vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec3 vP; uniform vec3 uSun; void main() {
          vec3 d = normalize(vP);
          vec3 sky = mix(vec3(0.75, 0.82, 0.9), vec3(0.12, 0.26, 0.55), pow(max(d.y, 0.0), 0.5));
          vec3 land = mix(vec3(0.34, 0.33, 0.3), vec3(0.10, 0.10, 0.08), pow(max(-d.y, 0.0), 0.4));
          vec3 c = mix(land, sky, smoothstep(-0.02, 0.03, d.y));
          c += vec3(1.0, 0.85, 0.6) * pow(max(dot(d, uSun), 0.0), 60.0) * 6.0;
          gl_FragColor = vec4(c, 1.0); }`,
      })))
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    const texture = pmrem.fromScene(scene, 0.01).texture
    pmrem.dispose()
    return texture
  }

  private resize() {
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(this.scale)
    this.renderer.setSize(innerWidth, innerHeight, false)
    this.composer.setPixelRatio(this.scale)
    this.composer.setSize(innerWidth, innerHeight)
  }

  /** Lowers the resolution when frames take too long, but not until pixels show, and raises it when there is room. */
  private adapt(dt: number) {
    if (dt > 0.2) return
    this.slow += dt
    if (++this.frames < 45) return
    const average = this.slow / this.frames
    this.slow = this.frames = 0
    const most = Math.min(devicePixelRatio, 1.5)
    const next = average > 0.0195 ? Math.max(1, this.scale * 0.88) : average < 0.0172 ? Math.min(most, this.scale * 1.05) : this.scale
    if (Math.abs(next - this.scale) > 0.02) {
      this.scale = next
      this.resize()
    }
  }

  private model(name: ModelId) {
    let m = this.models.get(name)
    if (!m) {
      const [id, load] = name.split('-') as [VehicleId, Top?]
      const falcon = id === 'falcon', pale = [new THREE.Color(1.5, 1.35, 1.25), new THREE.Color(0.5, 0.45, 0.6)] as const // thin in vacuum
      const rocket = buildRocket(id, load)
      const inner = falcon ? new THREE.Color(5.2, 3.3, 1.5) : new THREE.Color(3.9, 3.1, 4.8)
      const outer = falcon ? new THREE.Color(2.6, 0.75, 0.13) : new THREE.Color(1.9, 0.62, 0.95)
      const plume = id === 'upper' ? new Plume(this.noise, ...pale) : new Plume(this.noise, inner, outer)
      const upperPlume = falcon ? new Plume(this.noise, ...pale) : new Plume(this.noise, inner, outer)
      upperPlume.group.position.y = rocket.upperNozzle.y
      rocket.booster.add(plume.group)
      rocket.upper.add(upperPlume.group)
      const v = VEHICLES[id]
      const ship = id === 'ship' || id === 'hls'
      const mouth = MOUTH[id], [reach, strength] = id === 'dragon' ? [3, 0.6] : id === 'upper' ? [7, 1] : id === 'hls' ? [9, 0.9] : falcon ? [10, 1.2] : ship ? [14, 1] : [24, 1.2] // Dragon's burn clean, so they are fainter
      const turn = turners(id).map((places) => new Gas(this.noise, places, reach, mouth, strength))
      const plasma = new Plasma(this.noise, v.radius)
      const wake = new Wake(this.noise, v.radius, rocket.finTips)
      rocket.booster.add(...turn.map((t) => t.group), plasma.mesh, wake.group)
      m = { rocket, site: buildSite(id === 'ship' ? 'starship' : id), plume, upperPlume, turn, plasma, wake }
      this.models.set(name, m)
      this.scene.add(rocket.booster, rocket.upper, m.site.group)
      if (id === 'hls') {
        rocket.booster.add(this.small.group, ...this.thrusters.map((t) => t.jets.group))
        this.tanker = { ship: buildTanker(v.radius), struts: buildStruts(v.radius, TANKER.reach) }
        this.tanker.ship.rotation.z = -Math.PI / 2 // flies level
        rocket.booster.add(this.tanker.struts.group)
        this.scene.add(this.tanker.ship)
      }
      if (id === 'dragon') {
        const capsule = m.capsule = {
          escape: new Nozzles(this.noise, escapeNozzles(), 9, new THREE.Color(5, 2.6, 1)), brake: new Gas(this.noise, brakeNozzles(), 5, 0.09, 0.7),
          drift: Object.entries(drift()).map(([way, places]) => ({ way, jets: new Gas(this.noise, places, reach, mouth, strength) })),
        }
        rocket.booster.add(capsule.escape.group, capsule.brake.group, ...capsule.drift.map((d) => d.jets.group))
        if (!this.station) this.scene.add((this.station = buildStation()))
      }
    }
    return m
  }

  /** Call when a new flight starts. */
  reset(s: State) {
    const name = modelOf(s)
    this.model(name)
    if (s.part === 'launch' || s.part === 'moon') this.model(s.part === 'moon' ? 'hls' : 'ship') // built now, so the flight doesn't stutter at separation
    if (s.part !== 'full' && (s.id === 'falcon' || s.id === 'upper')) for (const id of ['upper', 'dragon'] as const) this.model(modelOf(s, id))
    this.shown = name
    this.phase = s.phase
    this.resumed = s.resumed
    this.dropped = this.failed = null
    this.shift = 0
    for (const [id, m] of this.models) {
      m.rocket.booster.visible = m.rocket.upper.visible = m.site.group.visible = id === name
      const riding = m.rocket.upper.getObjectByName('dragon')
      if (riding) riding.visible = true
    }
    if (this.station) this.station.visible = false
    this.smoke.clear()
    this.debris.clear()
    this.satellites.reset(s)
    this.flash = this.shake = this.close = this.burn = 0
    this.upperBurn = upperPower(s)
    this.lastMode = null
    this.ended = false
    this.model(name).rocket.pose(s, 0)
  }

  /** dt is real seconds, simDt is game seconds passed this frame (0 while paused). */
  render(s: State, dt: number, simDt: number, mode: CameraMode) {
    this.adapt(dt)
    this.time += simDt > 0 || mode === 'Menu' || s.result ? dt : 0
    if (modelOf(s) !== this.shown) this.partWays(s)
    const moon = atMoon(s), sun = moon ? LOW_SUN : SUN
    if (s.phase !== this.phase || s.resumed !== this.resumed) {
      const cut = s.resumed !== this.resumed
      this.phase = s.phase
      this.resumed = s.resumed
      if (cut || newScene(s)) {
        this.lastMode = null
        this.smoke.clear()
      }
    }
    const m = this.model(modelOf(s))
    const v = VEHICLES[s.id]
    const dragon = s.id === 'dragon'
    const crashed = s.result !== null && !s.result.ok && !(dragon && s.phase !== 'reentry' && baseY(s) > 1) // a capsule that missed the station or tore its parachutes is still there
    this.burn = !s.result ? s.power : crashed ? 0 : this.burn * Math.exp(-dt * WIND_DOWN)
    const power = this.burn
    const bx = baseX(s), by = baseY(s)
    const moving = simDt > 0 || s.result !== null

    if (moving) m.rocket.pose(s, dt) // holds still while paused, and settles after touchdown
    m.rocket.booster.visible = !crashed
    m.rocket.upper.visible = !(crashed && !s.upper)

    // Flames
    const lit = engineLayout(s.id).slice(0, s.engines)
    const wide = Math.max(0, ...lit.map(([x, z]) => Math.hypot(x, z))) + (s.id === 'falcon' ? 0.42 : s.id === 'upper' ? 1.3 : 0.6)
    this.spread += (wide - this.spread) * (power < 0.03 ? 1 : 1 - Math.exp(-dt * 5))
    const spread = this.spread
    m.plume.update(this.time, onSmall(s) || dragon ? 0 : power, spread, 16 + 25 * spread, moon ? 1e6 : s.y)
    const swivel = m.rocket.swivel * (s.engines > 3 ? 0.5 : 1) // the ship's three outer engines are fixed
    m.plume.group.rotation.z = swivel
    m.plume.group.position.x = HINGE * Math.sin(swivel)
    if (moving) this.upperBurn += (upperPower(s) - this.upperBurn) * (1 - Math.exp(-dt * 5))
    const nozzle = m.rocket.upperNozzle.r
    m.upperPlume.update(this.time, this.upperBurn, nozzle, 16 + 25 * nozzle, s.upper?.y ?? s.y)
    const wind = this.wind.set(-s.vx, -s.vy, 0).multiplyScalar(Math.min(1, dynamicPressure(s) / 1_500) / Math.max(1, speed(s)))
    m.turn.forEach((jets, i) => jets.update(this.time, moving ? dt : 0, s.result ? 0 : Math.max(0, i ? -s.rcs : s.rcs), airAt(s), wind))
    if (this.tanker) {
      this.small.update(this.time, dt, onSmall(s) ? power : 0)
      const firing: Record<string, number> = s.phase === 'refuel' && !s.result ? { up: s.pushX, down: -s.pushX, west: s.pushY, east: -s.pushY } : {} // it lies level, so its nose is `up`
      for (const { way, jets } of this.thrusters) jets.update(this.time, dt, Math.max(0, firing[way] ?? 0) * 2) // short bursts, even at full push
      const tanker = s.id === 'hls' ? s.depot : null
      this.tanker.ship.visible = tanker !== null
      if (tanker) this.tanker.ship.position.set(tanker.x - VEHICLES.hls.ref, tanker.y, 0)
      this.tanker.struts.swing(tanker ? 1 - THREE.MathUtils.smoothstep(s.docked > 0 ? 0 : fromDepot(s).gap, 6, 25) : 0)
    }
    if (m.capsule) {
      m.capsule.escape.update(this.time, dt, s.phase === 'escape' ? power : 0)
      m.capsule.brake.update(this.time, dt, s.phase === 'retro' ? power : 0)
      const firing: Record<string, number> = s.phase === 'docking' && !s.result ? { east: s.pushX, west: -s.pushX, up: s.pushY, down: -s.pushY } : {}
      for (const { way, jets } of m.capsule.drift) jets.update(this.time, dt, Math.max(0, firing[way] ?? 0) * 2)
      this.station!.visible = s.depot !== null
      if (s.depot) this.station!.position.set(s.depot.x, s.depot.y, 0)
      turnStation(this.station!, this.time)
      this.station!.getObjectByName('target')!.visible = mode === 'Docking view' || mode === 'Cabin'
      m.site.group.position.x = s.x // the sea is everywhere
    }
    const capsule = (s.id === 'falcon' ? m.rocket.upper : m.rocket.booster).getObjectByName('dragon')
    if (capsule) capsule.visible = mode !== 'Docking view' && mode !== 'Cabin' // the camera is in it
    const heat = airAt(s) * speed(s) ** 3

    // Tower arms close as the booster comes down between them.
    const height = by - v.target.y
    const wantClose = !returning(s) || s.id === 'falcon' ? 0 : s.result?.ok ? 1 : height < 34 && Math.abs(bx) < 14 ? 1 - clamp((height - 8) / 26, 0, 1) : 0
    this.close += (wantClose - this.close) * Math.min(1, dt * 3)
    m.site.update(this.close, s.phase === 'pad' ? 0 : Math.min(1, s.t / 2.6), this.time)

    if (moving) this.effects(s, simDt > 0 ? simDt : dt, power, spread, by)
    this.venting(s, simDt)
    if (this.dropped) {
      const d = this.dropped
      d.age += simDt
      const { ref } = d
      const back = d.back - ref + d.push * d.age + 5.5 * d.age ** 2 // the ship pulls away under its own engines
      const tilt = d.tilt - Math.min(2.6, 0.35 * (d.age - 2 * (1 - Math.exp(-d.age / 2)))) // the booster turns to go home, slowly at first
      d.group.position.set(bx - Math.sin(d.tilt) * back - Math.sin(tilt) * ref, by - Math.cos(d.tilt) * back - Math.cos(tilt) * ref, 0)
      d.group.rotation.z = -tilt
      d.group.visible = d.age < 25
      if (d.age >= 25) this.dropped = null
    }
    if (this.failed) this.fallBehind(this.failed, simDt)
    if (s.result && !this.ended && dragon && baseY(s) <= 1) this.splash(s, crashed)
    else if (crashed && !this.ended) this.explode(s)
    this.ended = s.result !== null

    // Light
    const space = moon ? 1 : 1 - Math.exp(-s.y / 14_000)
    this.sun.color.copy(moon ? MOONLIGHT : SUNLIGHT)
    this.fill.color.copy((moon ? MOONDUST : AIR)[0])
    this.fill.groundColor.copy((moon ? MOONDUST : AIR)[1])
    this.fill.intensity = 0.9 - 0.55 * space
    this.scene.environmentIntensity = moon ? 0.08 : 0.75 - 0.35 * space
    this.flash *= Math.exp(-dt * 2.2)
    const flicker = 0.9 + 0.1 * Math.sin(this.time * 61) * Math.sin(this.time * 37)
    this.fire.intensity = (power * spread * 35 * flicker + this.flash * 4000) * (1 - 0.92 * space)
    this.fire.position.set(bx - Math.sin(s.tilt) * 9, Math.max(by - Math.cos(s.tilt) * 9, 5), 0) // in line with the hull, so it lights the ground and not the rocket's sides

    this.aim(s, m.rocket, dt, mode, power, sun)
    m.site.hide(this.camera.position.y, s.y)
    this.sky.mesh.visible = !moon
    if (!moon) this.sky.show(s.id === 'falcon' || s.id === 'upper' || s.id === 'dragon' ? 'cape' : 'texas')
    this.moonSky.mesh.visible = moon
    if (mode === 'Cabin' && s.phase === 'docking' && !(this.filmed = !this.filmed)) this.filmDocking(s)
    ;(moon ? this.moonSky : this.sky).update(this.camera, this.time, 3e6 * leaving(s) ** 2) // the Earth drops away during the Moon burn
    this.camera.updateMatrixWorld()
    this.insidePass.enabled = mode === 'Cabin'
    if (mode === 'Cabin') this.lookInside(s, capsule!, dt, THREE.MathUtils.smoothstep(heat, 1e7, 1.2e8))
    const sin = Math.sin(s.tilt), cos = Math.cos(s.tilt), sp = Math.max(speed(s), 1)
    const windX = (s.vy * sin - s.vx * cos) / sp, windY = (-s.vx * sin - s.vy * cos) / sp // where the air blows, in the rocket's own axes
    const { smoothstep } = THREE.MathUtils
    m.rocket.booster.updateMatrixWorld()
    m.plasma.update(this.time, s.id === 'ship' ? THREE.MathUtils.smoothstep(heat, 1e6, 4.5e7) : 0, THREE.MathUtils.smoothstep(s.y, 34_000, 58_000),
      windX, windY, this.camera)
    const falling = (s.upper || dragon) && windY > 0.5
    const push = (airAt(s) * speed(s) ** 2) / 2
    m.wake.update(this.time, falling ? (dragon ? smoothstep(heat, 1e7, 1.2e8) : s.id === 'falcon' ? 0.6 * smoothstep(heat, 6e6, 1.1e8) : smoothstep(heat, 6e6, 2.6e8)) : 0, dragon ? smoothstep(s.y, 45_000, 75_000) : smoothstep(s.y, 16_000, 40_000), power,
      falling ? 0.4 * smoothstep(push, 9_000, 60_000) * smoothstep(16_000 - s.y, 0, 4_000) : 0, windX, windY)
    this.smoke.update(moving ? (simDt > 0 ? simDt : dt) : 0, this.camera, sun, moon)
    this.debris.update(moving ? dt : 0)
    this.satellites.update(s, simDt, this.camera, dragon ? m.rocket.booster.getObjectByName('trunk') : undefined)
    this.composer.render(dt)
  }

  /** Builds the cabin the first time, and lets the graphics card get it ready in the background: that takes most of a second. */
  readyCabin(s: State) {
    if (this.cabin) return this.cabin
    const cabin = this.cabin = buildCabin(this.scene.environment)
    this.insidePass.scene = cabin.scene
    cabin.update(s, 0, this.time, 0)
    this.renderer.setRenderTarget(this.composer.readBuffer) // the materials depend on what they are drawn to
    void this.renderer.compileAsync(cabin.scene, this.inside).then(() => cabin.reflect(this.renderer))
    this.renderer.setRenderTarget(null)
    return cabin
  }

  /** Films what the docking camera sees. */
  private filmDocking(s: State) {
    lookAhead(this.nose, s)
    this.sky.update(this.nose, this.time)
    const jets = this.model(modelOf(s)).capsule!.drift.map((d) => d.jets.group)
    const shown = jets.map((j) => j.visible)
    for (const j of jets) j.visible = false // the braking ones blow past the camera, a haze on so small a picture
    this.renderer.shadowMap.autoUpdate = false // the ones of the last frame will do
    this.renderer.setRenderTarget(this.film)
    this.renderer.render(this.scene, this.nose)
    this.renderer.setRenderTarget(null)
    this.renderer.shadowMap.autoUpdate = true
    jets.forEach((j, i) => (j.visible = shown[i]))
  }

  /** Puts the cabin's camera where the one outside is, seen from the capsule. */
  private lookInside(s: State, capsule: THREE.Object3D, dt: number, fire: number) {
    const cabin = this.readyCabin(s)
    cabin.update(s, dt, this.time, fire, s.phase === 'docking' ? this.film.texture : null)
    capsule.matrixWorld.clone().invert().multiply(this.camera.matrixWorld).decompose(this.inside.position, this.inside.quaternion, this.inside.scale)
    this.inside.aspect = this.camera.aspect
    this.inside.fov = this.camera.fov
    this.inside.updateProjectionMatrix()
  }

  /** Missions to orbit leave the booster at separation and go on with the ship or Dragon. */
  private partWays(s: State) {
    const old = this.model(this.shown)
    const was = this.shown.split('-')[0] as VehicleId
    old.rocket.upper.visible = old.site.group.visible = s.escaped // the pad stays in view, and the rocket for a moment
    this.shown = modelOf(s)
    const m = this.model(this.shown)
    m.rocket.booster.visible = m.site.group.visible = true
    m.rocket.pose(s, 0)
    this.satellites.reset(s)
    if (s.escaped) {
      old.rocket.upper.getObjectByName('dragon')!.visible = false
      const { x, y } = old.rocket.booster.position, { ref } = VEHICLES[was]
      this.failed = { rocket: old.rocket, age: 0, state: { ...s, id: was, escaped: false, x: x + Math.sin(s.tilt) * ref, y: y + Math.cos(s.tilt) * ref } }
      this.shift = OVER - VEHICLES.dragon.ref - upperBase(was) - ON_TOP
      return
    }
    if (s.phase !== 'climb') return void (old.rocket.booster.visible = false)
    const back = upperBase(was) + old.rocket.upper.position.distanceTo(old.rocket.booster.position)
    this.dropped = { group: old.rocket.booster, tilt: s.tilt, age: 0, back, ref: VEHICLES[was].ref, push: was === 'falcon' ? 3 : 15 }
    this.shift = -back
    this.spread = old.rocket.upperNozzle.r
    this.upperBurn = 0 // the ship's own engines take over this flame
  }

  /** The rocket Dragon escaped from flies on without engines and blows up. */
  private fallBehind(f: { rocket: Rocket; state: State; age: number }, dt: number) {
    const { rocket, state: s } = f
    f.age += dt
    if (s.y > VEHICLES[s.id].launchBase + VEHICLES[s.id].ref + 0.1) {
      s.vy -= 9.8 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
    }
    rocket.pose(s, dt)
    if (f.age < 1.4) return
    rocket.booster.visible = rocket.upper.visible = false
    this.explode(s)
    this.failed = null
  }

  /** Gas where the stages part: a wisp from Falcon's pushers, fire out of the open truss when Starship stages hot. */
  private venting(s: State, dt: number) {
    const hot = s.id !== 'falcon'
    const age = s.upper?.age ?? 0
    if (s.phase !== 'staging' || (hot ? !upperPower(s) || age > 1 : !s.upper || age > 0.3)) return
    const v = VEHICLES[s.id]
    const sin = Math.sin(s.tilt), cos = Math.cos(s.tilt)
    const along = v.length - v.ref - (hot ? 1.8 : 0)
    this.vent += dt * (hot ? 260 : 60)
    for (; this.vent > 1; this.vent--) {
      const a = Math.random() * Math.PI * 2
      const out = (hot ? 26 : 7) * (0.6 + Math.random() * 0.8)
      const vx = s.vx + cos * Math.cos(a) * out, vy = s.vy - sin * Math.cos(a) * out
      this.smoke.add({ // one frame back, because the smoke moves on before it is drawn
        x: s.x + sin * along + cos * Math.cos(a) * v.radius - vx * dt, y: s.y + cos * along - sin * Math.cos(a) * v.radius - vy * dt, z: Math.sin(a) * v.radius,
        vx, vy, vz: Math.sin(a) * out,
        ...(hot ? { size: 0.9, grow: 10, life: 0.3, alpha: 0.14 * upperPower(s), heat: 1.8 } : { size: 0.5, grow: 9, life: 0.9, alpha: 0.07 }),
      })
    }
  }

  /** Turns the chase camera around the rocket, in radians, or the cabin's around the crew. It stays there until reset. */
  turn(across: number, up: number) {
    if (this.lastMode === 'Cabin') {
      const g = this.glance
      g.homing = false
      g.across += across
      g.up = clamp(g.up + up * 0.4, -0.1, 0.95) // between the seats and the hatch
      return
    }
    this.homing = false
    this.across += across
    const rise = Math.asin(this.offset.y / this.offset.length())
    this.up = clamp(this.up + up, LOWEST - rise, HIGHEST - rise)
  }

  /** Moves the chase camera out (above 1) or in (below 1). It stays there until reset. */
  zoom(by: number) {
    this.homing = false
    this.zoomed = clamp(this.zoomed * by, Math.min(1, (CLOSEST * this.frame) / this.offset.length()), 4)
    if (Math.abs(this.zoomed - 1) < 0.01) this.zoomed = 1
  }

  /** Brings the chase camera, or the one in the cabin, back to its usual place. */
  resetTurn() {
    if (this.lastMode === 'Cabin') {
      this.glance.homing = true
      this.glance.across = Math.atan2(Math.sin(this.glance.across), Math.cos(this.glance.across)) // the short way round
      return
    }
    this.homing = true
    this.across = Math.atan2(Math.sin(this.across), Math.cos(this.across)) // the short way round
  }

  get turned() {
    if (this.lastMode === 'Cabin') return !this.glance.homing && (this.glance.across !== 0 || this.glance.up !== 0)
    return !this.homing && (this.across !== 0 || this.up !== 0 || this.zoomed !== 1)
  }

  private aim(s: State, rocket: Rocket, dt: number, mode: CameraMode, power: number, sun: THREE.Vector3) {
    const v = VEHICLES[s.id]
    const ground = mode === 'Ground' || mode === 'Steady ground'
    const kids = mode === 'Kids chase' || mode === 'Steady kids chase'
    const cut = mode !== this.lastMode
    this.lastMode = mode
    // Glide to the new framing when the stages part and when the landing starts
    const glide = cut ? 1 : 1 - Math.exp(-dt * 1.3)
    const dragon = s.id === 'dragon'
    this.frame += ((dragon ? roomFor(s) : returning(s) ? v.length : rocket.stackLength) - this.frame) * glide
    this.drop += ((s.phase === 'landing' || s.phase === 'touchdown' || s.phase === 'splashdown' || (s.phase === 'descent' && s.id !== 'ship') ? 0.22 : 0) - this.drop) * glide // leaves room for the flames
    const length = this.frame
    this.shift *= cut ? 0 : 1 - glide
    const middle = (dragon ? Math.max(0.6, length / 2 - OVER) : length / 2 - v.ref) + this.shift
    const cx = s.x + Math.sin(s.tilt) * middle
    const cy = s.y + Math.cos(s.tilt) * middle
    let near = dragon ? 0.5 : 2
    let fov = 40
    let end = 120_000 // nothing farther than this is drawn
    const height = baseY(s) - v.target.y
    const tall = this.camera.aspect < 1 // an upright phone or tablet
    const hint = 84 / innerHeight // the hint at the top
    // Share of the window left over the menu, or over the flight display (less a little for the hint) or the score
    const free = tall ? 1 - Math.max(0, $('display').offsetHeight / innerHeight - hint, $('result').offsetHeight / innerHeight) : 1
    const above = this.above = mode === 'Menu' ? 1 - $('menu').offsetHeight / innerHeight : this.above + (free - this.above) * glide

    if (mode === 'Docking view') { // out of the nose. Set back from the docking ring, so the port stays in sight on contact
      near = 1.1
      fov = tall ? 60 : 50
      lookAhead(this.camera, s)
    } else if (mode === 'Cabin') { // over the shoulder of the astronaut on the right, to see the crew, the screens and out of the windows
      fov = tall ? 84 : 62
      const capsule = (s.id === 'falcon' ? rocket.upper : rocket.booster).getObjectByName('dragon')!
      capsule.updateWorldMatrix(true, false)
      if (this.glance.homing) {
        const left = calm.matches ? 0 : Math.exp(-dt * 6)
        this.glance.across *= left
        this.glance.up *= left
      }
      const { eye, look, roll } = insideView(this.glance.across, this.glance.up)
      this.camera.position.copy(eye.applyMatrix4(capsule.matrixWorld))
      this.camera.up.set(0, 1, 0).transformDirection(capsule.matrixWorld)
      this.camera.lookAt(look.applyMatrix4(capsule.matrixWorld))
      this.camera.rotateZ(roll)
      if (tall) this.camera.rotateX(-Math.atan((1 - above) * Math.tan((fov * Math.PI) / 360))) // above the flight display
    } else if (mode === 'Onboard') {
      near = 0.3
      fov = 74
      const sin = Math.sin(s.tilt), cos = Math.cos(s.tilt)
      const at = (x: number, y: number, z: number) => new THREE.Vector3(baseX(s) + x * cos + y * sin, baseY(s) - x * sin + y * cos, z)
      const doorway = !dragon && (s.phase === 'orbit' || s.door > 0) // watch the satellites leave
      const parting = s.phase === 'staging' || (s.upper !== null && s.upper.age < 7) // look up, to watch the upper stage light and leave
      this.camera.position.copy(parting ? at(v.radius * 1.9, v.length * 0.97, v.radius * 1.9) : doorway ? at(-v.radius * 2.6, 40, v.radius * 1.9) : at(-v.radius * 1.55 - 0.4, v.length * 0.8, v.radius * 1.35))
      if (parting) this.camera.up.set(cos, -sin, 0)
      else this.camera.up.set(sin, cos, 0)
      if (s.phase === 'docking') { // along the hull, toward the station
        this.camera.position.copy(at(0.2, 1.2, 3.2))
        this.camera.up.set(0, 1, 0)
      }
      const top = s.upper ?? s, engine = v.length - v.ref
      this.camera.lookAt(parting ? new THREE.Vector3(top.x + Math.sin(top.tilt) * engine, top.y + Math.cos(top.tilt) * engine, 0) : doorway ? at(-v.radius * 1.1, SLOT.y - 0.5, 0) : s.phase === 'docking' ? at(0, 14, 0) : at(v.radius * 0.7, -v.length * 0.12, v.radius * 0.2))
    } else {
      const want = new THREE.Vector3()
      const target = new THREE.Vector3(cx, cy, 0)
      if (mode === 'Menu') {
        const a = 0.35 + Math.sin(this.time * 0.05) * 0.5
        want.set(Math.sin(a), 0.03, Math.cos(a)).multiplyScalar(length * (above ? 1.7 / above : 1.75))
        if (!above) {
          target.x += length * 0.44 * Math.cos(a) // leave room for the menu on the right
          target.z -= length * 0.44 * Math.sin(a)
        }
        want.y -= length * 0.2
      } else if (ground) {
        const x = returning(s) && !s.escaped ? v.target.x : 0
        this.camera.position.set(x + 170, 7, 430)
        const far = Math.hypot(cx - this.camera.position.x, cy, 430)
        if (far > 1500) near = far * 0.5 // keeps depth precise in the long zoom
        end = Math.max(end, far * 1.5) // the coast and the ship's re-entry go far beyond the usual limit
        fov = clamp((2 * Math.atan((length * (tall ? 0.7 : 0.95)) / above / far) * 180) / Math.PI, 0.005, 48)
      } else {
        // Chase: from the side, so tilt is easy to read. Higher up on the way down, to see the landing site.
        const back = returning(s) && s.phase !== 'boostback'
        const landing = s.phase === 'landing' || s.phase === 'touchdown' || s.phase === 'splashdown'
        const pad = returning(s) ? 0 : 1 - clamp(s.y / 300, 0, 1) // step back at the pad, so it clears the flight display
        const rise = landing ? (height > 500 ? 0.55 : 0.12 + 0.43 * clamp((height - 60) / 440, 0, 1)) : back ? 0.42 + 1.3 * leaving(s) : 0.12 // looks down at the Earth as it shrinks
        const far = tall ? Math.max(s.result ? 2 / above : 1.52 / (above - 2 * hint), (1.7 / this.camera.aspect) * Math.abs(Math.sin(s.tilt))) // steps back as the rocket tips over, to fit its length
          : landing && height < 500 ? 2.5 : back ? 2.4 : 1.85 + 0.55 * pad
        want.set(landing ? 0.3 : 0.34, rise, 1).normalize().multiplyScalar(length * far)
        if (s.depot) { // both ships in the picture
          const apart = s.depot.x - s.x
          const wheel = dragon && !kids ? 32 * THREE.MathUtils.smoothstep(apart, 15, 90) : 0 // from afar, shows the station's big wheel too
          target.x += (apart + wheel) / 2
          target.y += (s.depot.y - s.y) / 2
          if (dragon && tall) { // too narrow for a side view of the station: from behind Dragon, and more from the side as it closes in
            want.set(-167 - 0.72 * apart, 12, Math.max(20, 86 - 0.54 * apart)).multiplyScalar(Math.max(1, 0.46 / this.camera.aspect))
            target.x = s.depot.x + 11
          } else if (dragon && !kids && innerHeight <= 500) { // a phone on its side: also from behind, with the station between the readouts, 228 pixels wide on each side
            want.set(-98 - 0.39 * apart, 2, Math.max(5, 80 - 0.78 * apart)).multiplyScalar(Math.max(1, (0.9 * innerHeight) / Math.max(1, innerWidth - 456)))
            target.x = s.depot.x + 2
            target.y -= 1.6
            target.addScaledVector(new THREE.Vector3(0.63, 0, 0.77), 28 * Math.min(1, s.docked / 6)) // once docked, moves left to make room for the score
          } else if (dragon) {
            want.setLength(Math.max(length * far, (apart + wheel + 40) / (0.728 * this.camera.aspect)) * (kids ? 1.35 : 1))
            if (kids) target.add(new THREE.Vector3(0.09 * this.camera.aspect, -0.12, 0).multiplyScalar(want.length())) // clear of the big button
          }
          else { // one above the other, and clear of the flight display
            const room = tall ? (above - 2 * hint) * 0.95 : 0.55, high = s.y - s.depot.y
            want.set(-0.3, 0.36, 1).setLength(Math.max((Math.abs(apart) + 70) / (0.728 * this.camera.aspect), (high + 26) / (0.728 * room)))
            if (!tall) target.y -= want.length() * 0.05
          }
        }
        if (kids && !dragon && s.door > 0) { // close to the door, from its sunny side. Dragon's door is its nose cap
          const along = SLOT.y - 3, beside = v.radius * 2.2, sin = Math.sin(s.tilt), cos = Math.cos(s.tilt)
          target.set(baseX(s) + along * sin - beside * cos, baseY(s) + along * cos + beside * sin, 0)
          want.set(-0.55, 0.5, 1).setLength(tall ? 84 : 46)
        } else if (!tall) target.y -= length * (this.drop * (kids ? 1 : 0.4) + 0.07 * pad)
      }
      if (cut) this.offset.copy(want)
      if (!ground) {
        this.offset.lerp(want, glide)
        this.camera.position.copy(target)
        if (kids || mode === 'Chase' || mode === 'Steady chase') {
          if (this.homing) {
            const left = calm.matches ? 0 : Math.exp(-dt * 6)
            this.across *= left
            this.up *= left
            this.zoomed **= left
          }
          const place = new THREE.Spherical().setFromVector3(this.offset)
          const usual = place.radius, closest = Math.min(usual, CLOSEST * length)
          place.radius = Math.max(closest, usual * this.zoomed)
          if (place.radius < usual) this.camera.position.copy(target.lerp(want.set(cx, cy, 0), (usual - place.radius) / (usual - closest))) // in on the rocket, not on the middle of the scene
          place.theta += this.across
          place.phi = clamp(place.phi - this.up, Math.PI / 2 - HIGHEST, Math.PI / 2 - LOWEST)
          this.camera.position.add(want.setFromSpherical(place))
        } else this.camera.position.add(this.offset)
        this.camera.position.y = Math.max(this.camera.position.y, 3)
      }
      this.camera.up.set(0, 1, 0)
      this.camera.lookAt(target)
      if (above) this.camera.rotateX(-Math.atan((1 - above) * Math.tan((fov * Math.PI) / 360))) // centres the rocket in that share
    }

    // Shake from engines, air and blasts
    const air = Math.min(1, airAt(s) / 1.2)
    this.shake *= Math.exp(-dt * 1.8)
    const thrust = (fullThrust(v, s.engines, s.y) * power) / 7.6e6 // 1 is a Falcon 9 liftoff, about 10 a Super Heavy one
    const amount = calm.matches || mode.startsWith('Steady') ? 0 : (thrust ** 0.4 * 0.001 * (0.25 + air) + s.stress ** 3 * 0.004 * (s.result ? 0 : 1) + this.shake * 0.02) * (mode === 'Menu' ? 0 : fov / 40)
    const t = this.time * 23
    this.camera.rotateX(amount * (Math.sin(t * 1.3) + Math.sin(t * 2.9 + 1)))
    this.camera.rotateY(amount * (Math.sin(t * 1.7 + 2) + Math.sin(t * 3.1)))
    this.camera.near = near
    this.camera.far = end
    this.camera.fov = fov
    this.camera.updateProjectionMatrix()

    // The shadow map covers the rocket and what is around it. Near another ship it covers the whole approach and stays put on that ship.
    const low = s.y < 900 && !(dragon && !s.escaped)
    const [dx, dy, reach] = dragon ? [-25, 18, 85] : [-9, 58, 80]
    const cover = low ? 190 : s.depot ? reach : length
    const c = this.sun.shadow.camera
    if (c.right !== cover) {
      c.left = c.bottom = -cover
      c.right = c.top = cover
      c.near = 10
      c.far = 2600
      c.updateProjectionMatrix()
    }
    this.sun.shadow.bias = dragon && !low ? -0.00006 : -0.0004 // 16 cm or 1 m: the trunk's wall must shade what is right beside it
    const texel = (cover * 2) / 2048
    if (low) this.sun.target.position.set(Math.round(cx / texel) * texel, Math.round((cy * 0.55) / texel) * texel, 0)
    else if (s.depot) this.sun.target.position.set(s.depot.x + dx, s.depot.y + dy, 0)
    else this.sun.target.position.set(cx, cy, 0)
    this.sun.position.copy(this.sun.target.position).addScaledVector(sun, 1300)
  }

  private effects(s: State, dt: number, power: number, spread: number, by: number) {
    const random = (k: number) => (Math.random() - 0.5) * k
    const big = s.id === 'falcon' ? 1 : 1.7
    const nx = baseX(s), down = Math.cos(s.tilt)
    if (atMoon(s)) { // no air to roll through: the dust shoots out flat, and falls back far away
      const near = 1 - (by - VEHICLES.hls.target.y) / 70
      this.emit += near > 0 ? Math.min(dt, 0.05) * power * near * 260 : 0
      for (; this.emit > 1; this.emit--) {
        const a = Math.random() * Math.PI * 2, out = 5 + Math.random() * 12, push = 40 + Math.random() * 90
        this.smoke.add({
          x: nx + Math.cos(a) * out, z: Math.sin(a) * out, y: 0.5, vx: Math.cos(a) * push, vz: Math.sin(a) * push, vy: 0.5 + Math.random() * 4,
          size: 0.8, grow: 5, life: 1 + Math.random() * 1.6, alpha: 0.4, shade: 0.8,
        })
      }
      return
    }
    this.emit += Math.min(dt, 0.05) * power * 48 // few and dense: every layer of smoke costs a full redraw of what it covers
    while (this.emit > 1) {
      this.emit--
      const reach = 30 + 26 * spread
      if (by < reach * 1.5 && down > 0) {
        // Exhaust hits the ground and rolls outward.
        const a = Math.random() * Math.PI * 2
        const push = (45 + Math.random() * 75) * (1 - by / (reach * 1.8)) * Math.min(1.5, 0.6 + spread * 0.25)
        const pad = s.phase === 'pad' || s.phase === 'ascent'
        if (!pad && Math.random() < 0.5) continue // landings: a thin, low sheet of dust, so the touchdown stays in view
        this.smoke.add({
          x: nx - Math.sin(s.tilt) * by + Math.cos(a) * spread * 3, z: Math.sin(a) * spread * 3, y: 2,
          vx: Math.cos(a) * push, vz: Math.sin(a) * push * 0.8, vy: pad ? 3 + Math.random() * 11 : Math.random() * 2,
          size: (pad ? 5 : 2.5) * big, grow: (pad ? 9 : 3) * big, life: pad ? 7 + Math.random() * 5 : 1.6 + Math.random() * 1.4,
          alpha: pad ? 0.84 : 0.35, shade: pad ? 0.95 : 0.78, heat: Math.random() < 0.3 ? (pad ? 0.7 : 0.35) : 0.1,
        })
      }
      const clear = s.phase === 'landing' ? THREE.MathUtils.smoothstep(s.y, 250, 1500) : 1 // no trail near the ground: the rocket would sink into it
      if (s.y < 26_000 && s.phase !== 'pad' && Math.random() < 0.65 * clear) {
        const back = Math.random() * dt
        const length = s.id === 'dragon' ? 9 : 12 + 22 * spread
        this.smoke.add({
          x: nx - Math.sin(s.tilt) * length - s.vx * back + random(spread), y: by - down * length - s.vy * back, z: random(spread),
          vx: s.vx * 0.12 + random(6), vy: s.vy * 0.12 - 12, vz: random(6),
          size: spread * 1.5, grow: 4 * big + s.y / 2500, life: 5 + Math.random() * 4,
          alpha: 0.36 * Math.exp(-s.y / 16_000) * (s.id === 'falcon' ? 1 : 0.8), shade: s.id === 'falcon' ? 0.72 : 0.95, heat: 0.25,
        })
      }
    }
    if (s.broken && s.id === 'falcon') for (let k = 0; k < 2; k++) { // fire and black smoke around the dead engines
      this.smoke.add({
        x: nx + random(4), y: Math.max(2, by + Math.random() * 5), z: random(4), vx: s.vx * 0.85 + random(16), vy: s.vy * 0.85 + random(12), vz: random(16),
        size: 1.6, grow: 7, life: 1.2 + Math.random(), alpha: 0.8, shade: 0.2, heat: Math.random() < 0.6 ? 1.5 : 0.3,
      })
    }
    // Cold vapour rolls off the tanks before launch.
    if (s.phase === 'pad' && Math.random() < dt * 14) {
      const v = VEHICLES[s.id]
      this.smoke.add({
        x: v.radius * (Math.random() < 0.5 ? -1 : 1), z: v.radius * 0.8, y: by + v.length * (0.35 + Math.random() * 0.6),
        vx: 3 + random(2), vy: -2.5, vz: random(2), size: 0.9 * big, grow: 1.7 * big, life: 3.4, alpha: 0.26, shade: 1,
      })
    }
  }

  /** Water thrown up as Dragon comes down, or dust on land. */
  private splash(s: State, hard: boolean) {
    const big = hard ? 3 : 1
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2, out = (3 + Math.random() * 5) * big
      this.smoke.add({
        x: baseX(s) + Math.cos(a) * 1.9, y: 0.4, z: Math.sin(a) * 1.9, vx: Math.cos(a) * out, vz: Math.sin(a) * out, vy: (2 + Math.random() * 6) * big,
        size: 0.35 * big, grow: 1.5 * big, life: 0.8 + Math.random() * 1.1, alpha: 0.6, shade: 1.05,
      })
    }
    this.shake = 0.4 * big
  }

  private explode(s: State) {
    const v = VEHICLES[s.id]
    const size = returning(s) ? 1 : 1.6
    const big = (s.id === 'falcon' ? 1 : 1.8) * size
    const ground = baseY(s) < 60
    const random = (k: number) => (Math.random() - 0.5) * k
    const carry = ground ? 0 : 0.5
    for (let i = 0; i < 150; i++) {
      const along = Math.random() * v.length - v.ref
      const hot = i < 95
      const speed = (hot ? 75 : 45) * big
      this.smoke.add({
        x: s.x + Math.sin(s.tilt) * along, y: Math.max(3, s.y + Math.cos(s.tilt) * along), z: random(v.radius * 2),
        vx: s.vx * carry + random(speed * 2), vy: s.vy * carry + (ground ? Math.random() * speed * 1.2 : random(speed * 2)), vz: random(speed * 2),
        size: (4 + Math.random() * 6) * big, grow: (7 + Math.random() * 9) * big, life: hot ? 1.8 + Math.random() * 2.5 : 5 + Math.random() * 5,
        alpha: 0.85, heat: hot ? 1.5 : 0.35, shade: hot ? 0.4 : 0.24,
      })
    }
    this.debris.burst(s.x, Math.max(2, s.y - v.ref), v.length, s.vx, s.vy)
    this.flash = 1
    this.shake = 1.6
  }
}
