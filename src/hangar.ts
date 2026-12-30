// The rocket viewer: one model at a time on a plain backdrop, with a camera you can turn, move and zoom.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { buildCabin } from './cabin.ts'
import { startOf } from './guidance.ts'
import { updateHud } from './hud.ts'
import { buildRocket, type Rocket, type Top } from './rockets.ts'
import { castShadows } from './shadows.ts'
import { onPad, type State } from './sim.ts'
import { VEHICLES, type VehicleId } from './vehicles.ts'

interface Model { id: VehicleId; stack: boolean; load?: Top; inside?: boolean; about: [string, string][] }

export const MODELS: Record<string, Model> = {
  falcon: { id: 'falcon', stack: true, about: [['Height', '70 m'], ['Width', '3.7 m'], ['Engines', '9 Merlin, 1 on the upper stage'], ['Landing', 'Booster lands on its legs']] },
  'falcon-booster': { id: 'falcon', stack: false, about: [['Height', '41 m plus the black interstage'], ['Width', '3.7 m'], ['Engines', '9 Merlin'], ['Landing', 'On four fold-out legs']] },
  'falcon-dragon': { id: 'falcon', stack: true, load: 'crew', about: [['Height', '65 m'], ['Width', '3.7 m, Dragon 4 m'], ['Engines', '9 Merlin, 1 on the upper stage'], ['Landing', 'Booster lands on its legs, Dragon in the sea']] },
  'crew-dragon': { id: 'dragon', stack: false, load: 'crew', about: [['Height', '8.1 m with the trunk'], ['Width', '4 m'], ['Engines', '8 SuperDraco to escape, 16 small Draco'], ['Landing', 'In the sea under four parachutes']] },
  'crew-cabin': { id: 'dragon', stack: false, load: 'crew', inside: true, about: [['Crew', 'Up to 4'], ['Room', '9.3 m³'], ['Controls', 'Three touchscreens, with buttons below for emergencies'], ['Handle', 'Pull it to escape from the rocket']] },
  'cargo-dragon': { id: 'dragon', stack: false, load: 'cargo', about: [['Height', '8.1 m with the trunk'], ['Width', '4 m'], ['Engines', '16 small Draco, none to escape'], ['Landing', 'In the sea under four parachutes']] },
  starship: { id: 'starship', stack: true, about: [['Height', '124 m'], ['Width', '9 m'], ['Engines', '33 Raptor 3, 6 on Starship'], ['Landing', 'Both parts are caught by the tower']] },
  'super-heavy': { id: 'starship', stack: false, about: [['Height', '72 m'], ['Width', '9 m'], ['Engines', '33 Raptor 3'], ['Landing', 'Tower arms hold it by two grid fins']] },
  ship: { id: 'ship', stack: false, about: [['Height', '52 m'], ['Width', '9 m'], ['Engines', '6 Raptor 3, 3 of them for vacuum'], ['Landing', 'Tower arms hold it by two pins']] },
  hls: { id: 'hls', stack: false, about: [['Height', '52 m'], ['Width', '9 m'], ['Engines', '6 Raptor 3, and small ones high up for the landing'], ['Landing', 'On four legs, on the Moon']] },
}

const FLOOR_TO_HATCH = 2.9, MIDDLE = 1.75 // of the cabin, metres

export class Hangar {
  private hall = new THREE.Scene()
  scene = this.hall // the hall with the rockets, or the cabin
  private backdrop = backdrop()
  private cabinFor: (s: State) => ReturnType<typeof buildCabin>
  private time = 0
  readonly camera = new THREE.PerspectiveCamera(35, 1, 0.2, 2000)
  private controls: OrbitControls
  private panel: HTMLElement
  private rockets = new Map<string, Rocket>()
  private lamp = new THREE.DirectionalLight(0xdfeaff, 0.9) // follows the camera, so no side is ever black
  private shown: { rocket?: Rocket; cabin?: ReturnType<typeof buildCabin>; state: State; height: number } | null = null

  constructor(canvas: HTMLCanvasElement, panel: HTMLElement, environment: THREE.Texture | null, cabinFor: (s: State) => ReturnType<typeof buildCabin>) {
    this.panel = panel
    this.cabinFor = cabinFor
    this.hall.environment = environment
    this.hall.environmentIntensity = 0.75
    this.hall.background = this.backdrop
    const sun = new THREE.DirectionalLight(0xfff0dc, 3)
    sun.position.set(90, 130, 110)
    castShadows(sun, this.camera)
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.1
    Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 10, far: 400 })
    this.hall.add(sun, this.lamp, new THREE.HemisphereLight(0x30363c, 0xc4d0dc, 0.7)) // light from below, for the engines

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enabled = false
    this.controls.enableDamping = true
    this.controls.zoomToCursor = true
    this.controls.autoRotateSpeed = 0.8
    this.controls.addEventListener('start', () => { this.controls.autoRotate = false })
    addEventListener('resize', () => { if (this.controls.enabled) this.fit() })
  }

  show(name: string) {
    this.hide()
    this.controls.enabled = true
    if (MODELS[name].inside) return this.showCabin()
    const { id, stack, load } = MODELS[name], key = `${id}-${load}`, dragon = id === 'dragon'
    let rocket = this.rockets.get(key)
    if (!rocket) {
      rocket = buildRocket(id, load)
      this.rockets.set(key, rocket)
      this.hall.add(rocket.booster, rocket.upper)
    }
    for (const r of this.rockets.values()) r.booster.visible = r.upper.visible = false
    rocket.booster.visible = true
    rocket.upper.visible = stack

    // A flight state in the pose we want: ready for launch, or coming home with legs, fins and flaps out.
    const state = stack ? onPad(id, 'full', true) : id === 'ship' ? startOf(id, 'return', true) : id === 'hls' ? onPad(id, 'moon', true) : dragon ? onPad(id, load!, true) : startOf(id, 'full', true, 'landing')
    const trunk = dragon ? 3.45 : 0, height = trunk + (stack ? rocket.stackLength : VEHICLES[id].length)
    Object.assign(state, { x: 0, y: VEHICLES[id].ref + trunk - height / 2, tilt: 0, spin: 0, power: 0, trunk: dragon }) // centred on the middle of the model
    if (!stack && !dragon) state.phase = id === 'ship' ? 'descent' : id === 'hls' ? 'touchdown' : 'landing'
    if (id === 'hls') state.result = { ok: true, title: '', reason: '', score: 0, lines: [] } // standing on the Moon, so the hatch opens
    this.shown = { rocket, state, height }
    this.reset()
  }

  /** The cabin on the way to the space station. Its walls only show from the inside, so the near one never hides the crew. */
  private showCabin() {
    const state = startOf('falcon', 'crew', true, 'docking', true)
    const cabin = this.cabinFor(state)
    this.scene = cabin.scene
    this.shown = { cabin, state, height: FLOOR_TO_HATCH }
    this.reset()
  }

  hide() {
    this.controls.enabled = false
    this.shown?.cabin?.cutAway(null)
    if (this.scene !== this.hall) this.scene.background = null // in flight the view outside is behind it
    this.scene = this.hall
  }

  /** Back to the whole rocket, turning slowly. */
  reset() {
    this.controls.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches
    this.fit()
    const { height, cabin } = this.shown!
    const free = this.panel.offsetWidth < innerWidth ? 1 : 1 - this.panel.offsetHeight / innerHeight
    const far = (height * 0.66) / Math.tan((this.camera.fov * Math.PI) / 360) / free
    this.controls.minDistance = cabin ? 0.4 : 2
    this.controls.maxDistance = far * 2
    this.controls.maxTargetRadius = height * 0.6
    this.controls.cursor.set(0, cabin ? MIDDLE : 0, 0)
    this.controls.target.copy(this.controls.cursor)
    if (cabin) this.camera.position.set(-0.55, 0.35, -0.83) // from behind the seats, to see the screens
    else this.camera.position.set(0.55, 0.12, 0.83)
    this.camera.position.normalize().multiplyScalar(far).add(this.controls.target)
    this.controls.update()
  }

  /** Centres the model in the part of the window the panel leaves free. */
  private fit() {
    const w = innerWidth, h = innerHeight
    const beside = this.panel.offsetWidth < w
    this.camera.aspect = w / h
    this.camera.setViewOffset(w, h, beside ? this.panel.offsetWidth / 2 : 0, beside ? 0 : this.panel.offsetHeight / 2, w, h)
  }

  update(dt: number) {
    const { rocket, cabin, state } = this.shown!
    this.controls.update(dt)
    if (cabin) {
      state.t += dt
      state.phaseTime += dt
      updateHud(state, 'Cabin', 1, 1) // the screens show the same numbers
      cabin.update(state, dt, this.time += dt, 0)
      cabin.cutAway(this.camera.position)
      this.scene.background = this.backdrop
      return
    }
    rocket!.pose(state, dt)
    // Keep the camera out of the hull: leave by the nearest way, the side or an end.
    const p = this.camera.position
    const side = VEHICLES[this.shown!.state.id].radius * 1.5 + 0.5, end = this.shown!.height / 2 + 2
    const across = Math.hypot(p.x, p.z)
    if (across < side && Math.abs(p.y) < end) {
      if (end - Math.abs(p.y) < side - across) p.y = Math.sign(p.y) * end
      else {
        const k = side / Math.max(across, 0.01)
        p.x *= k
        p.z *= k
      }
    }
    this.lamp.position.copy(this.camera.position)
    this.lamp.target.position.copy(this.controls.target)
    this.lamp.target.updateMatrixWorld()
  }
}

function backdrop() {
  const canvas = document.createElement('canvas')
  canvas.width = 4
  canvas.height = 512
  const c = canvas.getContext('2d')!
  const g = c.createLinearGradient(0, 0, 0, 512)
  g.addColorStop(0, '#1b2732')
  g.addColorStop(0.55, '#4a5f70')
  g.addColorStop(1, '#18212a')
  c.fillStyle = g
  c.fillRect(0, 0, 4, 512)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}
