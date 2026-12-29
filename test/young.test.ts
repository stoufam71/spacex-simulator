import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RIDES, WORDS, type RideName } from '../src/kids.ts'
import { GREEN, PLANS, YoungRide } from '../src/young.ts'

const names = Object.keys(RIDES) as RideName[]
interface Child { fps?: number; ahead?: number; hands?: boolean; press?: (r: YoungRide) => boolean }
const careful = (r: YoungRide) => r.now

/** Plays until the ride is over. A child looks at the bar and lets go a little before the middle. */
function play(r: YoungRide, { fps = 60, ahead: look = 0.7, hands = true, press = careful }: Child = {}) {
  let seconds = 0, last = r.aim.at
  while (!r.done && !r.missed) {
    if (r.open && press(r)) r.press()
    const { at, green } = r.aim, ahead = at + (at - last) * fps * look
    last = at
    r.hand = hands && r.steering && Math.abs(ahead) > green * 0.7 ? -Math.sign(ahead) : 0
    r.tick(1 / fps)
    seconds += 1 / fps
    assert.ok(seconds < 150, `${r.say} never ends`)
  }
  return r
}

for (const name of names) for (const side of [1, -1]) {
  for (const fps of [10, 20, 60, 120]) test(`${name}, side ${side}, ${fps} fps: a careful child earns three stars`, () => {
    const r = play(new YoungRide(name, side), { fps })
    assert.equal(r.missed, null)
    assert.deepEqual(r.marks, [true, true, true])
    assert.equal(r.stars, 3)
  })

  test(`${name}, side ${side}: hands off misses, and the second try can still be won`, () => {
    const r = play(new YoungRide(name, side), { hands: false, press: (r) => name === 'satellites' || careful(r) })
    assert.ok(r.missed)
    assert.equal(r.done, false)
    const before = r.state.t
    r.tick(1 / 60)
    assert.equal(r.state.t, before, 'nothing moves behind the message')
    r.retry()
    assert.equal(r.missed, null)
    assert.equal(play(r).stars, 3)
  })

  test(`${name}, side ${side}: a child who lets go too soon or too late still gets home`, () => {
    for (const ahead of [0, 0.3, 1.5]) assert.equal(play(new YoungRide(name, side), { ahead }).missed, null, `${ahead} s`)
  })

  test(`${name}, side ${side}: an arrow held all the way always ends the ride`, () => {
    for (const hand of [-1, 1]) {
      const r = new YoungRide(name, side)
      for (let t = 0; !r.done && !r.missed; t += 1 / 30) {
        if (r.open) r.press()
        r.hand = hand
        r.tick(1 / 30)
        if (name === 'satellites' && t > 60) break // here it only keeps turning, and waits
        assert.ok(t < 150, 'stuck')
      }
    }
  })
}

test('a press outside the green costs the timing star only', () => {
  for (const name of ['land', 'tower', 'moon'] as const) {
    const r = play(new YoungRide(name, 1), { press: () => true })
    assert.deepEqual(r.marks, [false, true, true], name)
  }
  assert.deepEqual(play(new YoungRide('dragon', 1), { press: () => true }).marks, [true, false, false])
})

test('nobody presses: the autopilot does, late', () => {
  const r = new YoungRide('tower', 1)
  while (!r.open) r.tick(1 / 60)
  while (r.open) r.tick(1 / 60)
  assert.equal(r.say === 'late' || r.steering, true)
  assert.equal(r.marks[0], false)
})

test('the press can be in the green long enough to hit', () => {
  const r = new YoungRide('tower', 1)
  while (!r.open) r.tick(1 / 60)
  let good = 0
  while (r.open) { if (r.now) good += 1 / 60; r.tick(1 / 60) }
  assert.ok(good > 0.7 && good < 1, `${good} s`)
  assert.ok(GREEN[0] > 0)
})

test('a satellite sent the wrong way is lost, and the ride goes on', () => {
  const r = new YoungRide('satellites', 1)
  while (!r.open || !r.still) r.tick(1 / 60)
  assert.equal(r.press(), true)
  assert.equal(r.say, 'offTarget')
  play(r)
  assert.deepEqual(r.marks, [false, true, true])
  assert.equal(r.stars, 2)
})

test('every word used is there in both languages', () => {
  for (const { moments, steer, tip, cheer, rows, fact } of Object.values(PLANS))
    for (const word of [steer, tip, cheer, fact, ...rows, ...moments.flatMap((m) => [m.say, m.key])]) {
      assert.ok(WORDS[word].en && WORDS[word].id, word)
    }
})
