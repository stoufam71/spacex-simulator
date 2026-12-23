// Exhaust, smoke, fire and debris.
import * as THREE from 'three'
import { SUN } from './sky.ts'

export class Plume {
  readonly group = new THREE.Group()
  private layers: THREE.ShaderMaterial[] = []

  constructor(noise: THREE.Texture, inner: THREE.Color, outer: THREE.Color) {
    const geometry = new THREE.CylinderGeometry(1, 1, 1, 40, 48, true).translate(0, -0.5, 0)
    // Wide soft flame, bright body, hot core with shock diamonds
    for (const [width, length, gain, sharp, core] of [[1.45, 1, 0.3, 1.6, 0], [1, 0.8, 0.7, 1.8, 0], [0.55, 0.5, 1.5, 1.4, 1]]) {
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uPower: { value: 0 }, uAir: { value: 1 }, uRadius: { value: 1 }, uLength: { value: 1 },
          uShape: { value: new THREE.Vector4(width, length, gain, sharp) }, uCore: { value: core },
          uInner: { value: inner }, uOuter: { value: outer }, uNoise: { value: noise },
        },
        vertexShader: /* glsl */ `
          uniform float uTime, uAir, uRadius, uLength, uPower;
          uniform vec4 uShape;
          varying vec3 vNormalV, vView;
          varying float vT, vA;
          void main() {
            float t = -position.y;
            float thin = 1.0 - uAir;
            // Thick air squeezes the flame, thin air lets it balloon
            float low = 1.0 + 0.35 * sin(min(t * 9.0, 3.14)) * (1.0 - t) - 0.35 * t;
            float high = 1.0 + 11.0 * pow(t, 0.62);
            float r = uRadius * uShape.x * mix(low, high, thin * thin * thin);
            r *= 1.0 + 0.05 * sin(uTime * 47.0 + t * 30.0) * t;
            vec3 p = vec3(position.x * r, -t * uLength * uShape.y * (0.55 + 0.45 * uPower), position.z * r);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            vNormalV = normalize(normalMatrix * vec3(position.x, 0.0, position.z));
            vView = normalize(-mv.xyz);
            vT = t;
            vA = atan(position.z, position.x);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime, uPower, uAir, uCore;
          uniform vec4 uShape;
          uniform vec3 uInner, uOuter;
          uniform sampler2D uNoise;
          varying vec3 vNormalV, vView;
          varying float vT, vA;
          void main() {
            float facing = abs(dot(normalize(vNormalV), normalize(vView)));
            float edge = pow(facing, uShape.w + 1.2 * vT);
            float n = texture2D(uNoise, vec2(vA * 0.32, vT * 0.8 + uTime * -2.6)).r;
            float n2 = texture2D(uNoise, vec2(vA * 0.16 + 0.4, vT * 0.35 - uTime * 1.7)).g;
            float body = edge * smoothstep(1.0, 0.25, vT + (n - 0.5) * 0.55) * (0.55 + 0.9 * n2);
            float diamonds = 1.0 + uCore * uAir * 1.6 * pow(0.5 + 0.5 * cos(vT * 48.0), 6.0) * (1.0 - vT);
            vec3 color = mix(uInner, uOuter, smoothstep(0.0, 0.55, vT + (1.0 - facing) * 0.35));
            float thin = 1.0 - uAir;
            float fade = mix(1.0, 0.045 * (1.0 - vT), thin); // spread thin up high, so the rocket shows through
            gl_FragColor = vec4(color * body * diamonds * uShape.z * fade * uPower, 1.0);
          }`,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      })
      this.layers.push(material)
      const m = new THREE.Mesh(geometry, material)
      m.frustumCulled = false
      m.renderOrder = 20
      this.group.add(m)
    }
  }

  update(time: number, power: number, radius: number, length: number, altitude: number) {
    this.group.visible = power > 0.02
    const air = Math.exp(-altitude / 11_000)
    for (const { uniforms: u } of this.layers) {
      u.uTime.value = time % 100
      u.uPower.value = power
      u.uAir.value = air
      u.uRadius.value = radius
      u.uLength.value = length * (1 + 1.6 * (1 - air))
    }
  }
}

/** White gas from the small thrusters that turn the rocket. Attach to the hull. */
export class Jets {
  readonly group = new THREE.Group()
  private sides: { turns: number; material: THREE.ShaderMaterial }[] = []
  private push = 0 // smoothed, so only one side shows at a time

  /** rows: height of each thruster row, and 1 if it sits above the centre of mass or -1 below. */
  constructor(noise: THREE.Texture, radius: number, length: number, rows: [y: number, end: number][]) {
    const cone = new THREE.CylinderGeometry(1, 0.1, 1, 24, 12, true).translate(0, 0.5, 0).rotateZ(-Math.PI / 2)
    for (const turns of [1, -1]) {
      const material = new THREE.ShaderMaterial({
        uniforms: { uNoise: { value: noise }, uTime: { value: 0 }, uPower: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec3 vN, vV;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vN = normalMatrix * normal;
            vV = -mv.xyz;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uNoise;
          uniform float uTime, uPower;
          varying vec3 vN, vV;
          varying vec2 vUv;
          void main() {
            float n = texture2D(uNoise, vec2(vUv.x, vUv.y * 0.6 - uTime * 3.0)).r;
            float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
            float a = edge * pow(max(1.0 - vUv.y, 0.0), 1.4) * (0.5 + n) * uPower;
            gl_FragColor = vec4(vec3(0.95, 0.98, 1.05), min(a, 0.95));
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      })
      this.sides.push({ turns, material })
      for (const [y, end] of rows) for (const splay of [-0.4, 0.4]) {
        const angle = (turns * end > 0 ? Math.PI : 0) + splay // gas leaves on the side the hull is pushed away from
        const jet = new THREE.Mesh(cone, material)
        jet.position.set(Math.cos(angle) * radius, y, -Math.sin(angle) * radius)
        jet.rotation.y = angle
        jet.scale.set(length, length * 0.22, length * 0.22)
        jet.renderOrder = 12
        this.group.add(jet)
      }
    }
  }

  update(time: number, dt: number, firing: number) {
    this.push += ((Math.abs(firing) > 0.06 ? Math.sign(firing) * 0.4 + firing * 0.6 : 0) - this.push) * (1 - Math.exp(-dt / 0.1))
    for (const { turns, material } of this.sides) {
      material.uniforms.uPower.value = Math.max(0, this.push * turns)
      material.uniforms.uTime.value = time % 100
    }
    this.group.visible = Math.abs(this.push) > 0.01
  }
}

interface Puff {
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  size: number; grow: number
  age: number; life: number
  alpha: number; heat: number; shade: number; spin: number
}

const MAX = 1500

/** Camera-facing smoke puffs, shaded as if they were round. Hot ones glow. */
export class Smoke {
  readonly mesh: THREE.Mesh
  private puffs: Puff[] = []
  private a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
  private b = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
  private geometry = new THREE.InstancedBufferGeometry()
  private material: THREE.ShaderMaterial

  constructor(noise: THREE.Texture) {
    const quad = new THREE.PlaneGeometry(2, 2)
    this.geometry.index = quad.index
    this.geometry.setAttribute('position', quad.getAttribute('position'))
    this.geometry.setAttribute('aPos', this.a)
    this.geometry.setAttribute('aLook', this.b)
    this.geometry.instanceCount = 0
    this.material = new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: noise }, uSunV: { value: new THREE.Vector3() }, uCenter: { value: new THREE.Vector3() } },
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aLook;
        uniform vec3 uCenter;
        varying vec2 vUv;
        varying vec4 vLook;
        varying float vHeight;
        void main() {
          vUv = position.xy;
          vLook = aLook;
          vec4 mv = viewMatrix * vec4(uCenter, 1.0) + vec4(mat3(viewMatrix) * aPos.xyz, 0.0);
          mv.xy += position.xy * aPos.w;
          vec3 up = vec3(viewMatrix[1][0], viewMatrix[1][1], 0.0);
          vHeight = (aPos.y + uCenter.y + dot(up.xy, position.xy) * aPos.w) / aPos.w;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform vec3 uSunV;
        varying vec2 vUv;
        varying vec4 vLook; // alpha, heat, shade, spin
        varying float vHeight;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float c = cos(vLook.w), s = sin(vLook.w);
          vec2 q = mat2(c, -s, s, c) * vUv;
          vec4 n = texture2D(uNoise, q * 0.19 + vLook.w * 0.37);
          float a = smoothstep(1.0, 0.25, r + (n.r - 0.5) * 0.9) * vLook.x * smoothstep(0.0, 0.4, vHeight);
          vec3 normal = normalize(vec3(vUv + (n.gb - 0.5) * 0.9, sqrt(max(0.0, 1.0 - r * r)) + 0.15));
          float light = 0.5 + 0.5 * dot(normal, uSunV);
          vec3 smoke = vLook.z * mix(vec3(0.34, 0.38, 0.46), vec3(1.05, 0.98, 0.88), light);
          vec3 fire = mix(vec3(2.4, 0.42, 0.05), vec3(9.0, 4.6, 1.5), smoothstep(0.5, 1.0, vLook.y * (0.6 + n.a * 0.8)));
          gl_FragColor = vec4(mix(smoke, fire, clamp(vLook.y * 1.4 * (0.4 + n.r), 0.0, 1.0)), a);
        }`,
      transparent: true, depthWrite: false,
    })
    this.mesh = new THREE.Mesh(this.geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 10
  }

  add(p: Partial<Puff> & { x: number; y: number }) {
    if (this.puffs.length >= MAX) this.puffs.shift()
    this.puffs.push({
      z: 0, vx: 0, vy: 0, vz: 0, size: 4, grow: 4, age: 0, life: 4, alpha: 0.5, heat: 0, shade: 0.9, spin: Math.random() * 6.28, ...p,
    })
  }

  clear() { this.puffs.length = 0 }

  update(dt: number, camera: THREE.Camera) {
    this.puffs = this.puffs.filter((p) => (p.age += dt) < p.life)
    const center = this.material.uniforms.uCenter.value as THREE.Vector3
    center.copy(camera.position)
    this.material.uniforms.uSunV.value.copy(SUN).transformDirection(camera.matrixWorldInverse)
    const slow = Math.exp(-dt * 0.9)
    this.puffs.forEach((p, i) => {
      p.vx *= slow; p.vy *= slow; p.vz *= slow
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt
      p.size += p.grow * dt
      p.y = Math.max(p.y, p.size * 0.35)
      const t = p.age / p.life
      this.a.setXYZW(i, p.x - center.x, p.y - center.y, p.z - center.z, p.size)
      this.b.setXYZW(i, p.alpha * Math.min(1, t * 12) * (1 - t) ** 1.3, p.heat * Math.max(0, 1 - t * 2.2), p.shade, p.spin + p.age * 0.15)
    })
    this.a.needsUpdate = this.b.needsUpdate = true
    this.geometry.instanceCount = this.puffs.length
  }
}

export class Debris {
  readonly mesh: THREE.InstancedMesh
  private bits: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; size: THREE.Vector3 }[] = []

  constructor() {
    this.mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.6, metalness: 0.6 }), 90)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.castShadow = true
  }

  clear() { this.bits = []; this.mesh.count = 0 }

  burst(x: number, y: number, length: number, vx: number, vy: number) {
    const random = (k: number) => (Math.random() - 0.5) * k
    this.bits = Array.from({ length: 90 }, () => ({
      p: new THREE.Vector3(x + random(length * 0.2), y + Math.random() * length * 0.6, random(length * 0.2)),
      v: new THREE.Vector3(vx * 0.3 + random(90), Math.max(vy * 0.2, -30) + 15 + Math.random() * 60, random(90)),
      r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0),
      size: new THREE.Vector3(0.3 + Math.random() * length * 0.06, 0.15 + Math.random() * 0.5, 0.3 + Math.random() * length * 0.04),
    }))
    this.mesh.count = this.bits.length
  }

  update(dt: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion()
    this.bits.forEach((b, i) => {
      if (b.p.y > 0.3) {
        b.v.y -= 9.81 * dt
        b.r.x += dt * 5
        b.r.y += dt * 3
        b.p.addScaledVector(b.v, dt)
        b.p.y = Math.max(b.p.y, 0.2)
      }
      this.mesh.setMatrixAt(i, m.compose(b.p, q.setFromEuler(b.r), b.size))
    })
    if (this.bits.length) this.mesh.instanceMatrix.needsUpdate = true
  }
}
