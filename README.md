# Booster Home

A 3D rocket game for the browser. Launch a Falcon 9 (Block 5) or a Super Heavy + Starship (V3), separate the stages, turn the booster around and bring it home: on its legs for Falcon 9, or into the tower's arms for Super Heavy.

**[Play it in your browser](https://spacexsimulator.web.app/)**

![A Falcon 9 booster turning around just after stage separation](docs/separation.jpg)

| | |
|---|---|
| ![Super Heavy and Starship lifting off](docs/liftoff.jpg) | ![Falcon 9 landing on its legs](docs/landing.jpg) |
| ![Super Heavy coming down between the tower arms](docs/catch.jpg) | ![Starship glowing during re-entry](docs/reentry.jpg) |

![Starship standing upright in orbit while Starlink satellites leave through its door](docs/satellites.jpg)

Fan-made. Not affiliated with SpaceX.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer, and a desktop browser with WebGL 2.

```sh
npm install
npm run dev
```

Then open the address it prints, usually http://localhost:5173/.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the game for development, with live reload |
| `npm test` | Runs the flight tests |
| `npm run build` | Checks the types and writes the finished game to `dist/` |
| `npm run preview` | Serves the finished game from `dist/` |

`dist/` is a static site, so any web host can serve it. It expects to be at the root of a domain. For a subfolder, build with `npm run build -- --base=./`.

Every push to `main` runs the tests and publishes the game to Firebase Hosting (`.github/workflows/publish.yml`). To publish by hand, run `npm run build`, then `firebase deploy`. The old GitHub Pages address forwards to the game (`redirect/`).

## Controls

| Key | Action |
|---|---|
| `W` / `S` or `↑` / `↓` | Throttle up / down |
| `A` / `D` or `←` / `→` | Tilt left / right |
| `E` | Crew Dragon: escape from the rocket, until the stages separate |
| `Space` | Engines on / off at any time, as often as you like. Near the end of the climb it separates the stages |
| `F` | Game speed: 1x, 2x, 4x, 8x |
| `C` | Camera: Chase, Steady chase, Ground, Steady ground, Onboard, Cabin with a crew on board, and Docking view while Dragon docks. The steady ones never shake. Onboard looks up at the upper stage while the stages part. Cabin sits behind the astronauts in Crew Dragon, whose three screens show the flight as it happens, with the docking camera's picture on the middle one while Dragon docks. Docking view looks out of Dragon's nose: put the crosshair on the port's cross, and it turns green when you are level enough to dock. Also works after the flight ends |
| Drag, `V` | Turn the Chase camera around the rocket, or the Cabin camera around the crew. Put it back |
| Scroll, `+`, `-` | Zoom the Chase camera |
| `P` | Pause |
| `R` | Retry |
| `M` | Mute |

The message at the top of the screen tells you what to do next.

### Tablets and phones

Flight buttons appear on touch screens: tilt under the left thumb, throttle and **Engine** under the right, with speed, camera and pause at the top. Drag the picture to turn the Chase or Cabin camera, pinch to zoom the Chase camera, and tap **Reset view** to put it back. Phones and tablets work either way round.

## Kids' rides

**Kids' rides** in the menu is for children, in English or Indonesian. In the rides for ages 4 to 7, the autopilot flies, and one big button does the exciting parts: launch, split, turn, land, catch, send a satellite, park, open the parachutes. The white ring around the button shows the time left. If it runs out, the game helps and the ride goes on, so nothing can crash. There are five rides, each with three stars. Every sentence is read aloud if the device has a voice for that language: tap the speech bubble to hear it again. The camera button changes the view, and turns yellow for the steady views, which don't shake. Drag the picture to look around the rocket; the camera button puts the view straight again.

The menu button first asks for an age. **4–7** opens those one-button rides. **8+** opens the same five with steering:

- Steer with the two arrows on the screen, the arrow keys or WASD. The bar shows how far you are from the middle. The autopilot keeps the throttle.
- Press the big button (or Space) while it is green.
- A ride can miss. One press then goes back to where the steering began.
- Each of the three stars is for one thing, such as timing or a soft landing. The best result of each ride stays in the browser.

## Rocket viewer

**View rockets** in the menu shows each model up close: Falcon 9, its booster with the legs out, Falcon 9 with Crew Dragon, Crew and Cargo Dragon, Crew Dragon's cabin with the astronauts, the full Starship stack, Super Heavy, Starship and the Moon lander. Drag to rotate, right-drag or use two fingers to move, scroll or pinch to zoom.

## Missions

Pick a rocket, then a mission. Falcon 9 has four:

- **Booster landing:** ascent, boostback, descent and landing.
- **Crew Dragon:** launch, climb to orbit, docking with the space station, deorbit burn, re-entry and splashdown. Dock at 0.4 m/s or less. On the way home, drop the trunk before you brake, keep the heat shield forward, and open the small parachutes at about 5.5 km and the main ones at about 1.8 km.
- **Cargo Dragon:** the same trip without a crew, and without escape engines.
- **Escape practice:** a Crew Dragon launch where the rocket fails at a random moment. Fire the capsule away within 4 seconds and bring it down at sea. Other launches never fail by chance.

Starship has four:

- **Booster:** ascent, boostback, descent and landing.
- **Ship return:** re-entry, belly flop, then flip and catch.
- **Satellites:** launch, then stay with Starship after stage separation and follow the tilt marker up to orbit at 275 km. Turn the ship upright with its engines toward the Earth, open the door and release 24 Starlinks one at a time with `Space`. One released while the ship turns too fast hits the door and is lost. With the door open you can also turn the ship to aim: with the door toward the Earth a satellite falls and burns up, and with the door toward space it leaves the Earth. Only the ones in orbit count for the score. Then turn the engines forward, brake until the landing point reaches the tower, and fly the return. Based on Starship Flight 16 (December 2026). The orbit is simplified, a real push is far too weak to change where a satellite goes, the long coast is skipped, and the satellite and door sizes are estimates.
- **Moon:** launch the Moon lander, climb to orbit, dock with a tanker, burn for the Moon, brake into lunar orbit, brake again on the way down, and land on its legs near the south pole. The days in between are skipped.

**Fly** sets how much of it you play:

- **Whole mission:** from the start to the landing.
- **Start from:** begin at any phase and fly on to the landing. Landing is the best place to start.
- **One phase:** only that phase, with its own score.

**Length: Short** skips the long waits, such as the climb to orbit and the drift under the parachutes. Once the ship is steady on the marker, the picture cuts to about 10 seconds before the next thing to do. A Moon mission takes about two thirds of the time, a plain booster flight only a little less than usual.

## Difficulty

- **Assisted:** you light the landing burn and the rocket brakes for you. Let go of `A` and `D` to stop drifting. On the climb to orbit, turn to the marker once and the ship follows it from there. Super Heavy and Starship hover above the arms until you hold `S` to lower them. The catch zone is wider and landing fuel lasts longer.
- **Manual:** nothing steadies the rocket. You stop every turn, do all the braking and hold the hover yourself.

Falcon 9 cannot hover in either mode. Even one engine at its lowest throttle pushes harder than the nearly empty booster weighs, so it has to reach zero speed just as it reaches the pad.

## Landing limits

| | Falcon 9 | Super Heavy and Starship |
|---|---|---|
| Vertical speed | 6 m/s | 5 m/s |
| Sideways speed | 3 m/s | 2.5 m/s |
| Tilt | 7° | 5° |
| Distance from centre | 24 m | 5 m (8 m in Assisted) |

On the Moon the limits are 3 m/s down, 1.5 m/s sideways, 6° of tilt and 40 m from the site. Touch the tanker at no more than 0.8 m/s.

Boosters steer with gas thrusters in thin air. As the air thickens their grid fins take over, and near the pad the thrusters help again.

The number of burning engines changes by itself. Near the end of a landing it drops to the smallest set once you are slower than 45 m/s (160 km/h) and close to upright.

<details>
<summary>Easter egg (spoiler)</summary>

Type `auto` at any time to let the autopilot fly. Type it again to take back control. On a tablet or phone, tap the flight title at the top left three times to turn it on, and tap **Autopilot on** to turn it off. While it is on, the phases are listed at the top left, or on a phone in a row at the bottom, in place of the flying buttons: one click on a phase takes you straight to it, forward or back. It lands on the tower in one steady burn, without hovering. If you had already started the landing burn, it finishes your landing the slower way.

</details>

## How the code is organised

Built with TypeScript, [Three.js](https://threejs.org) and Vite. The rockets, launch sites, effects and sounds are all made in code, so there are no model or audio files.

| File in `src/` | Role |
|---|---|
| `sim.ts` | Flight physics, mission phases, landing rules and scoring |
| `vehicles.ts` | Rocket data: mass, thrust, engines, limits |
| `kids.ts`, `young.ts`, `kidsScreen.ts`, `kids.css`, `kids/` | Kids' rides: the rides and their words, the steering for ages 8 and up, the screen, and its icons, pictures and font (Fredoka, Open Font License) |
| `guidance.ts` | On-screen hints, mission start points and the autopilot |
| `main.ts` | Menu, keys and the frame loop |
| `hud.ts` | Flight display and result card |
| `view.ts` | Cameras, lights and drawing each frame |
| `rockets.ts` | Rocket models |
| `sites.ts`, `falconPad.ts`, `starshipPad.ts`, `padParts.ts` | Launch and landing sites |
| `moon.ts` | The Moon mission from the tanker on: flight, hints and scoring |
| `lander.ts`, `moonScene.ts` | Moon lander and the struts that hold the tanker, the Moon's ground and sky |
| `dragon.ts` | Dragon from docking to splashdown, and the escape: flight, hints and scoring |
| `capsule.ts` | Dragon, parachutes, upper stage and space station models |
| `cabin.ts`, `crew.ts`, `screens.ts` | Inside Crew Dragon: the cabin, the astronauts, and what the three screens show |
| `sky.ts`, `effects.ts`, `audio.ts` | Sky and Earth, flames and smoke, sound |

`sim.ts` and `guidance.ts` do not depend on the graphics, so the tests in `test/` fly whole missions without a browser. To change how a rocket flies, edit `vehicles.ts` and run `npm test`.

The physics is simplified for play. Flight happens in one vertical plane, and the numbers are approximate.
