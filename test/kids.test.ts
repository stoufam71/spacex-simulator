import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Ride, RIDES, WORDS, type RideName } from '../src/kids.ts'

const names = Object.keys(RIDES) as RideName[]

/** Plays a ride. `wait` is how long the child takes to press, in seconds. */
function play(name: RideName, wait: number, fps = 60) {
  const ride = new Ride(name)
  let time = 0, open = 0, quiet = 0, longest = 0
  const said = new Set<string>([ride.say])
  for (; !ride.done && time < 300; time += 1 / fps) {
    open = ride.open ? open + 1 / fps : 0
    quiet = ride.open ? 0 : quiet + 1 / fps
    longest = Math.max(longest, quiet)
    if (ride.open && (open >= wait || (name === 'land' && !ride.timed && open > 1))) ride.press()
    ride.tick(1 / fps)
    said.add(ride.say)
  }
  return { ride, time, longest, said: [...said] }
}

for (const name of names) {
  for (const [who, wait] of [['quick', 0.2], ['slow', 5.8], ['no', Infinity]] as const) for (const fps of [10, 20, 60, 120])
    test(`${name}: ${who} presses at ${fps} frames a second end well`, () => {
      const { ride } = play(name, wait, fps)
      assert.ok(ride.done && ride.state.result?.ok, `${ride.state.phase}: ${ride.state.result?.title}: ${ride.state.result?.reason}`)
      const skipped = RIDES[name].stars
      assert.equal(ride.stars, wait === Infinity ? skipped + 1 : 3)
    })

  test(`${name}: short enough for a small child`, () => {
    const { time, longest } = play(name, 1)
    assert.ok(time < 75, `${time.toFixed(0)} s`)
    assert.ok(longest < 25, `${longest.toFixed(0)} s without a press`)
  })

  test(`${name}: hammering the button is harmless`, () => {
    const ride = new Ride(name)
    for (let t = 0; !ride.done && t < 300; t += 1 / 60) { ride.press(); ride.tick(1 / 60) }
    assert.ok(ride.state.result?.ok)
    assert.equal(ride.stars, 3)
  })
}

test('the launch waits as long as it takes', () => {
  const ride = new Ride('land')
  for (let t = 0; t < 60; t += 1 / 60) ride.tick(1 / 60)
  assert.equal(ride.state.phase, 'pad')
  assert.ok(ride.open)
})

test('each press sends one satellite', () => {
  const ride = new Ride('satellites')
  const sent: number[] = []
  while (!ride.done) { if (ride.press()) { for (let i = 0; i < 30; i++) ride.tick(1 / 60); sent.push(3 - ride.state.sats) } ride.tick(1 / 60) }
  assert.deepEqual(sent, [1, 2, 3])
})

test('the sentences come in order', () => {
  assert.deepEqual(play('land', 1).said, ['ready', 'flying', 'split', 'turn', 'land', 'landed'])
  assert.deepEqual(play('dragon', 1).said, ['park', 'hello', 'chutes', 'floating', 'splash'])
  assert.deepEqual(play('satellites', 1).said, ['send', 'one', 'two', 'three'])
  assert.ok(play('land', Infinity).said.includes('help'))
})

test('every sentence exists in both languages', () => {
  for (const [word, { en, id }] of Object.entries(WORDS)) assert.ok(en && id && en !== id, word)
})
