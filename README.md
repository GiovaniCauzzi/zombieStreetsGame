# Quarantine Line

A top-down zombie-outbreak defence game that runs in the browser. Pick any place on Earth (real streets and buildings come from OpenStreetMap) or a generated town. Then place defences and call in air support to save as many civilians as you can.

## Run it

Open `index.html` in Chrome, Edge or Firefox. There is nothing to install and no build step.

- Generated towns work offline.
- Real places need an internet connection. Map data is downloaded from the public OpenStreetMap servers (Overpass API, with three mirrors) and place search uses Nominatim or Photon. No API keys are needed. A busy city centre can take up to a minute to download, and a smaller map size loads faster.

## How a match goes

1. **Preparation.** You can see the patient-zero area (the red dashed circle). Spend your starting funds on defences, then press **Start outbreak**.
2. **Outbreak.** Bitten civilians turn into zombies. New outbreaks are flagged 15 seconds before they start, and walkers sometimes mutate into brutes. Income keeps coming in, so keep building.
3. **End.** You win by wiping out the infection, or by holding out until the evacuation at 10:00 (9:00 on Easy, 11:00 on Hard). Your score is the percentage of civilians still alive.

| Key | Unit | Cost | What it does |
|---|---|---|---|
| 1 | Sniper | $250 | Sits on a rooftop. Long range, shoots brutes first, can't be reached. |
| 2 | MG turret | $300 | High damage at short range. Needs a clear line of fire. |
| 3 | Mortar | $450 | Long-range splash damage over rooftops. Can kill civilians. |
| 4 | Garrison | $400 | Soldiers hold a building, shoot out of it and shelter civilians. |
| 5 | Safe zone | $500 | Fenced compound that civilians run into. Zombies have to break the fence. |
| 6 | Gunship | $350 | Circles a spot for 18 s and shoots only zombies. 25 s cooldown. |
| 7 | Airstrike | $600 | Drag to aim a 90 m bombing strip. Kills everyone in it. 45 s cooldown. |

You can upgrade, repair or sell a unit after selecting it. Red flags mark failures: a breached safe zone, a destroyed turret, a horde massing at a shelter, a new outbreak.

**Controls:** drag or WASD to pan, mouse wheel or pinch to zoom, 1–7 to build (hold Shift to place several), right-click or Esc to cancel, Space to pause, U to upgrade, R to repair, M to mute. Touch works too.

## Files

- `js/map.js`: generated towns, and downloading and parsing OpenStreetMap data
- `js/world.js`: collision, line of sight and the pathfinding grids
- `js/game.js`, `js/sim.js`, `js/orders.js`: the rules, the simulation and player commands
- `js/render.js`, `js/ui.js`, `js/audio.js`: drawing, input, HUD and synthesized sound

`index.html?test=600` runs a scripted 10-minute match headlessly and writes the results into the page title.
