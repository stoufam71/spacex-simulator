# Young Pilot Implementation Plan

**Goal:** the five kids' rides with steering, timing, misses and earned stars, for ages 8 and up.
**Spec:** `docs/superpowers/specs/2026-12-29-young-pilot-design.md`
**Architecture:** `Ride` (src/kids.ts) keeps the shared flying loop and gets four small hooks. `YoungRide` (src/young.ts) overrides them. `KidsScreen` shows either kind.

## Global constraints
- 4–7 rides and the normal game keep their behaviour; their tests stay as they are.
- `sim.ts`, `moon.ts`, `dragon.ts` and `guidance.ts` are not changed.
- Every word in English and Indonesian, in `WORDS`.

## Tasks
- [x] 1. `test/young.test.ts`: a careful child gets 3 stars on every ride, from both sides and at 10, 20, 60 and 120 frames a second; hands off misses every ride that is steered; a retry after a miss can still be won; presses outside the green cost only the timing star; held arrows never leave a ride stuck.
- [x] 2. Hooks in `Ride`, then `YoungRide` until those tests pass.
- [x] 3. Page: age choice, arrows, bar, readouts, green ring, miss, finish list, fact, best stars.
- [x] 4. Checks: all tests, build, the five rides in a browser at 1440x900, 390x844 and 844x390, both languages, a 4–7 ride and the normal game.
- [x] 5. README.

## Review focus
- An arrow held while the page loses focus must let go.
- Pausing while steering must not move the ship.
- Storage switched off must not break a ride.
- Hurried taps after a miss must not skip the message.
- A 4–7 ride after an 8+ ride must show none of the new controls.
