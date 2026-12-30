// All sound is generated: filtered noise for engines, wind and blasts, short tones for cues.
export class Sound {
  private context: AudioContext | null = null
  private master!: GainNode
  private noise!: AudioBuffer
  private engine!: { gain: GainNode; filter: BiquadFilterNode }
  private rumble!: { gain: GainNode; filter: BiquadFilterNode }
  private wind!: { gain: GainNode; filter: BiquadFilterNode }
  muted = false

  /** Browsers only allow sound after a click or key press, so call this from one. */
  start() {
    if (this.context) return void this.context.resume()
    const c = (this.context = new AudioContext())
    const limiter = c.createDynamicsCompressor()
    this.master = c.createGain()
    this.master.gain.value = this.muted ? 0 : 0.7
    this.master.connect(limiter).connect(c.destination)
    this.noise = c.createBuffer(1, c.sampleRate * 4, c.sampleRate)
    const d = this.noise.getChannelData(0)
    let brown = 0
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1
      brown = (brown + 0.03 * w) / 1.03
      d[i] = brown * 2.6 + w * 0.16
    }
    const loop = (type: BiquadFilterType, rate: number) => {
      const source = c.createBufferSource()
      source.buffer = this.noise
      source.loop = true
      source.playbackRate.value = rate
      const filter = c.createBiquadFilter()
      filter.type = type
      const gain = c.createGain()
      gain.gain.value = 0
      source.connect(filter).connect(gain).connect(this.master)
      source.start()
      return { gain, filter }
    }
    this.engine = loop('lowpass', 1)
    this.rumble = loop('lowpass', 0.45)
    this.wind = loop('bandpass', 1.3)
    this.wind.filter.Q.value = 0.7
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (this.context) this.master.gain.setTargetAtTime(muted ? 0 : 0.7, this.context.currentTime, 0.05)
  }

  /** air: 1 at sea level, 0 in space. size: about 1 for one small engine, 6 for a full booster. */
  update(power: number, size: number, air: number, pressure: number, quiet: boolean) {
    if (!this.context) return
    const t = this.context.currentTime
    const set = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, 0.08)
    const loud = quiet ? 0 : power * (0.35 + 0.65 * air) * Math.min(1, 0.45 + size * 0.1)
    set(this.engine.gain.gain, loud * 0.8)
    set(this.engine.filter.frequency, 260 + 1500 * air * (0.5 + power * 0.5))
    set(this.rumble.gain.gain, loud * 1.5)
    set(this.rumble.filter.frequency, 85 + size * 6)
    set(this.wind.gain.gain, quiet ? 0 : Math.min(0.5, pressure / 90_000))
    set(this.wind.filter.frequency, 350 + pressure / 60)
  }

  private burst(frequency: number, seconds: number, volume: number, delay = 0) {
    if (!this.context) return
    const c = this.context
    const at = c.currentTime + delay
    const source = c.createBufferSource()
    source.buffer = this.noise
    const filter = c.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(frequency, at)
    filter.frequency.exponentialRampToValueAtTime(50, at + seconds)
    const gain = c.createGain()
    gain.gain.setValueAtTime(volume, at)
    gain.gain.exponentialRampToValueAtTime(0.001, at + seconds)
    source.connect(filter).connect(gain).connect(this.master)
    source.start(at, Math.random())
    source.stop(at + seconds)
  }

  explosion() { this.burst(2600, 3.6, 3) }
  clunk() { this.burst(600, 0.5, 1.4) }

  /** A satellite leaves: the latch opens, it slides along its rails, and is let go. Two soft notes if it goes where it should. */
  deploy(ok: boolean) {
    this.burst(2400, 0.09, 1.1)
    this.slide(0.08, 1.5)
    this.burst(420, 0.4, 1.2, 1.55)
    if (ok) { this.tone(659, 1.7, 0.6, 0.05); this.tone(988, 1.85, 0.9, 0.05) }
  }

  private slide(delay: number, seconds: number) {
    if (!this.context) return
    const c = this.context
    const at = c.currentTime + delay
    const source = c.createBufferSource()
    source.buffer = this.noise
    const filter = c.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = 4
    filter.frequency.setValueAtTime(380, at)
    filter.frequency.exponentialRampToValueAtTime(1100, at + seconds)
    const gain = c.createGain()
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(0.9, at + seconds * 0.7)
    gain.gain.linearRampToValueAtTime(0, at + seconds)
    source.connect(filter).connect(gain).connect(this.master)
    source.start(at, Math.random() * 0.4)
    source.stop(at + seconds)
  }

  tone(frequency: number, delay = 0, seconds = 0.12, volume = 0.09) {
    if (!this.context) return
    const c = this.context
    const at = c.currentTime + delay
    const osc = c.createOscillator()
    osc.frequency.value = frequency
    const gain = c.createGain()
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(volume, at + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds)
    osc.connect(gain).connect(this.master)
    osc.start(at)
    osc.stop(at + seconds)
  }

  success() { [392, 494, 587, 784].forEach((f, i) => this.tone(f, i * 0.13, 0.7, 0.11)) }
}
