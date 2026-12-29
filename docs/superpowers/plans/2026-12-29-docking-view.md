# Docking view: plan

**Goal:** a nose camera with a crosshair for Dragon's docking, in the adult game.
**Spec:** `docs/superpowers/specs/2026-12-29-docking-view-design.md`

**How:** the view is one more entry at the end of `CAMERAS`. Outside docking the list is one shorter, so the choice falls back to Onboard. The camera sits inside the capsule, and its near plane is at the docking ring, which cuts the hull away and keeps the port in sight on contact.

1. [x] `view.ts`, `capsule.ts`: `'Docking view'` in `CAMERAS`, its branch in `aim`, and the port target, visible in this mode only. Check: port centred when level, no hull, still visible when docked.
2. [x] `main.ts`: pick the camera from the list for the current phase. Check: `C` offers it while docking only, and Onboard follows when the phase ends.
3. [x] `index.html`, `hud.ts`, `style.css`: crosshair, green within `portOf(s).wide`, strip on upright phones. Check: 1280x720, 390x844, 360x740, 844x390.
4. [x] `README.md`: name the camera. Run `npm test` and `npm run build`.

**Watch for:** the autopilot's docking, a missed or too-fast docking, kids' Dragon ride, tanker docking.
