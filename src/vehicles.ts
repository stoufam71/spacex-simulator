// Rocket data: rounded public figures, adjusted where the game plays better.
// Units are SI: metres, kilograms, newtons, radians.

export type VehicleId = 'falcon' | 'starship' | 'ship' | 'hls' | 'upper' | 'dragon' // starship is the full stack, ship is the upper stage coming home alone, hls is the one for the Moon, upper is Falcon's second stage with Dragon on top

export const deg = Math.PI / 180

export interface Vehicle {
  name: string
  dry: number // booster without propellant
  prop: number // booster propellant at liftoff
  upperMass: number // everything above the booster
  reserve: number // propellant to keep for the way home: the staging cue
  length: number // booster only
  radius: number
  ref: number // height of the centre of mass above the booster's base
  engineThrust: number // one engine at sea level
  vacuumGain: number // vacuum thrust / sea-level thrust
  isp: number
  minThrottle: number
  engines: { ascent: number; boostback: number; entry: number; landing: number; final: number }
  dragUp: number // drag area nose first, m²
  dragDown: number // drag area engines first
  lift: number // side-force area; must exceed dragDown so leaning steers the falling booster
  control: { rcs: number; gimbal: number; fins: number } // angular acceleration, rad/s²
  bendLimit: number // max dynamic pressure x sin(angle to the airflow), Pa
  loadLimit: number // max dynamic pressure for the returning booster, Pa
  entryBurn: { start: number; endSpeed: number } | null
  landingAltitude: number // the landing phase starts here
  launchBase: number // height of the base on the launch mount
  target: { x: number; y: number } // where the base must end up
  limits: { sink: number; drift: number; tilt: number; miss: number }
  turn: { start: number; scale: number; max: number } // ascent tilt programme
}

export const ARMS_Y = 97.4 // the tower's catch arms, their rails are 0.35 m higher

export const VEHICLES = {
  falcon: {
    name: 'Falcon 9',
    dry: 25_600,
    prop: 396_000,
    upperMass: 126_000,
    reserve: 70_000,
    length: 47.5,
    radius: 1.83,
    ref: 16,
    engineThrust: 845_000,
    vacuumGain: 1.08,
    isp: 283,
    minThrottle: 0.5,
    engines: { ascent: 9, boostback: 3, entry: 3, landing: 1, final: 1 },
    dragUp: 4,
    dragDown: 18,
    lift: 48,
    control: { rcs: 0.09, gimbal: 0.35, fins: 0.3 },
    bendLimit: 11_000,
    loadLimit: 90_000,
    entryBurn: { start: 56_000, endSpeed: 480 },
    landingAltitude: 5_000,
    launchBase: 6,
    target: { x: -1200, y: 3.4 },
    limits: { sink: 6, drift: 3, tilt: 7 * deg, miss: 24 },
    turn: { start: 400, scale: 26_000, max: 58 * deg },
  },
  starship: { // V3 (Block 3), first flown in May 2026
    name: 'Super Heavy + Starship',
    dry: 275_000,
    prop: 3_650_000,
    upperMass: 1_800_000,
    reserve: 430_000,
    length: 72.3,
    radius: 4.5,
    ref: 27,
    engineThrust: 2_450_000, // Raptor 3
    vacuumGain: 1.07,
    isp: 330,
    minThrottle: 0.37,
    engines: { ascent: 33, boostback: 13, entry: 13, landing: 13, final: 3 },
    dragUp: 24,
    dragDown: 150,
    lift: 260,
    control: { rcs: 0.07, gimbal: 0.22, fins: 0.22 },
    bendLimit: 11_000,
    loadLimit: 240_000,
    entryBurn: null,
    landingAltitude: 5_000,
    launchBase: 20,
    target: { x: 0, y: ARMS_Y + 0.35 - 64.83 }, // hangs from the pins under two of its grid fins
    limits: { sink: 5, drift: 2.5, tilt: 5 * deg, miss: 5 },
    turn: { start: 500, scale: 24_000, max: 68 * deg },
  },
} as Record<VehicleId, Vehicle>

// Starship falls belly first, so its broadside area does the braking.
VEHICLES.ship = {
  ...VEHICLES.starship,
  name: 'Starship',
  dry: 120_000,
  prop: 45_000, // landing propellant only
  upperMass: 0,
  reserve: 45_000,
  length: 52,
  ref: 22,
  engines: { ascent: 6, boostback: 3, entry: 3, landing: 3, final: 1 },
  dragDown: 60,
  lift: 540,
  control: { rcs: 0.07, gimbal: 0.45, fins: 0.6 },
  bendLimit: Infinity, // built to fly sideways: heat is what breaks it
  loadLimit: 54_000_000, // here: heating (dynamic pressure x speed) with the belly facing the airflow, W/m²
  landingAltitude: 2_500,
  target: { x: 0, y: ARMS_Y + 0.35 - 38.9 }, // hangs from its catch pins
}

// The lander: no flaps, no tiles, and legs instead of catch pins. It never flies through air.
VEHICLES.hls = {
  ...VEHICLES.ship,
  name: 'Starship HLS',
  prop: 640_000, // after refuelling
  reserve: 0,
  isp: 355,
  control: { rcs: 0.07, gimbal: 0.2, fins: 0 },
  target: { x: 0, y: 0.7 }, // the feet reach this far below the hull
  limits: { sink: 3, drift: 1.5, tilt: 6 * deg, miss: 40 },
}

// Falcon's second stage carrying Dragon. Its base is the end of the engine bell.
VEHICLES.upper = {
  ...VEHICLES.falcon,
  name: 'Falcon 9 upper stage',
  dry: 16_000, // with Dragon
  prop: 107_000,
  upperMass: 0,
  reserve: 0,
  length: 20.5,
  ref: 8,
  engineThrust: 1_200_000, // stronger and thriftier than the real one: it takes over slower and higher here
  vacuumGain: 1,
  isp: 400,
  minThrottle: 0.39,
  engines: { ascent: 1, boostback: 1, entry: 1, landing: 1, final: 1 },
  control: { rcs: 0.05, gimbal: 0.2, fins: 0 },
  entryBurn: null,
}

// The capsule. Its base is the heat shield, the trunk hangs below that.
VEHICLES.dragon = {
  ...VEHICLES.upper,
  name: 'Dragon',
  dry: 9_600,
  prop: 1_400,
  length: 4.6,
  radius: 2,
  ref: 1.6,
  engineThrust: 11_000, // stronger than the real thrusters, which take over ten minutes
  engines: { ascent: 4, boostback: 4, entry: 4, landing: 4, final: 4 },
  isp: 300,
  minThrottle: 0.3,
  dragUp: 8,
  dragDown: 18.5, // heat shield first
  lift: 6, // less than dragDown, so the capsule flies toward the side its nose leans to
  control: { rcs: 0.3, gimbal: 0, fins: 0 },
  loadLimit: 420_000_000, // heating (dynamic pressure x speed) with the shield square to the airflow, W/m²
  target: { x: 40_000, y: 0 }, // at sea, well off the coast
  limits: { sink: 11, drift: 20, tilt: Math.PI, miss: 1_000 },
}

export const COAST_X = 700 // east of this line is ocean
export const TOWER_X = -20 // catch tower centre
export const TOWER_HALF = 6
