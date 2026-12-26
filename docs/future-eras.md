# Skysail, Stargazer, Moonward and Twin Hollows

Four playable eras follow Riverlight. Together they tell one story: the town takes to the
sky, discovers the Moon, then sends its own prospectors to a new frontier, as the
founders did in 1865. The tone stays warm: neighbors, gardens and homecomings.
The Willowkin stay part of every chapter. They tend the floating orchards, know
every star by name and ride the ribbon as seedlings to plant the first Moon
gardens. The garden neighbor's street walks continue into the new Skyward quarter.

| Era         | Year | Saved id    | Architecture  | Story beat                                                            |
| ----------- | ---- | ----------- | ------------- | --------------------------------------------------------------------- |
| Skysail Age | 2185 | `skysail`   | `sail`        | Riverlight glass is light enough to fly; sails and floating orchards. |
| Stargazer   | 2230 | `stargazer` | `observatory` | Domes and a great telescope find crystal glints on the Moon.          |
| Moonward    | 2270 | `moonward`  | `homestead`   | A space elevator beside the mine supplies Moon homesteads.            |

A fourth era, Twin Hollows (2300), takes the town to the Moon; see
[Twin Hollows](#twin-hollows-2300) below.

## Looks that evolve

Each era keeps every building's purpose and massing but gives it a new silhouette:

- **Skysail** — stilted timber decks, sailcloth saddles stretched between masts,
  saffron pennants, kites and little garden islands floating on tethers. Cream,
  saffron and teal. Boardwalk streets and a wind-spiral fountain.
- **Stargazer** — night-blue ceramic walls, copper cornices, starlit arched
  windows and white observatory domes split by a viewing slit; telescopes and
  violet orbit rings crown the finished buildings. Star-path streets and an orrery.
- **Moonward** — the frontier gables return in moon-white ceramic with gold trim,
  navy solar shingles, barn-red porches and round airlock doors; landing beacons
  and dishes crown the finished buildings. Heritage brick streets and the very
  first well, restored under a moon-glass cap.

The renderer is shared. `src/data/futureArchitecture.js` holds the three palettes
(the cozy colour roles, so paint, watermill and SVG consumers read the same keys),
the family → archetype table and the nine landmark forms. `buildings/future.js`
composes the archetypes (homes, hall, shop, workshop, water, station, culture,
research, farm, landing, garden, mast, concert, studio, tower, square) from the
era's kit in `buildings/future/{sail,observatory,homestead}.js`. A kit supplies
`block`, `roof`, `round`, `cap`, `door`, `wing` (level 2), `crown` (level 3) and
`prop`. A later era can reuse a kit or add one without new archetype code. The
unit shapes (gable, tensile saddle, dome, octagon, peak, pennant) are created once
per diorama in `futureShapes.js`. `TownFutureBuilding.vue` draws the same pieces
for the SVG fallback. The city renderer registry dispatches the building, airport
lounge, airport grounds and bridge hooks by architecture.

## New buildings and the Skyward quarter

The garden lane (x = 72) now crosses the railway into the Skyward quarter, two
rows of large lots behind the tracks. The space elevator stands on its own lot
west of the mine hill, reached by a new road between the radio tower and the park
that crosses the railway beside the station.

| Era       | Building           | Effects                    |
| --------- | ------------------ | -------------------------- |
| Skysail   | Sky harbour        | 4 visitors, 2 comfort      |
| Skysail   | Cloud orchard      | 4 food, 4 water, 1 comfort |
| Skysail   | Windsong lofts     | 4 homes, 1 comfort         |
| Stargazer | Great telescope    | 4 visitors, 2 comfort      |
| Stargazer | Dewlight gardens   | 4 food, 4 water, 1 comfort |
| Stargazer | Starlight terraces | 4 homes, 1 comfort         |
| Moonward  | Space elevator     | 6 visitors, 3 comfort      |
| Moonward  | Moonpost           | 2 visitors, 2 comfort      |
| Moonward  | Mission homesteads | 4 homes, 1 comfort         |

Effects scale with each building's level, as for every city building. Prices
continue the Riverlight steps (modernization 13.6k–22k, new buildings 15.5k–24.5k),
and the space elevator carries the major-landmark premium and a two-puzzle first
stage. Town needs tests confirm every finished era houses everyone.

## Optional monument sites

Monument sites open every other era, so of these four eras only Stargazer and
Twin Hollows add one (see [town personalisation](town-personalisation.md#monument-sites)).
Each offers three designs; they are cosmetic, never gate progression and take one
upgrade per later era.

| Era          | Site             | Where                      | Designs                                                       |
| ------------ | ---------------- | -------------------------- | ------------------------------------------------------------- |
| Stargazer    | Stargazers’ Lawn | Beyond the Skyward quarter | Orrery Garden, Comet Arch, Aurora Dome                        |
| Twin Hollows | Homecoming Green | Beyond the Skyward quarter | Twin-lantern Walk, Earth and Moon Garden, Family Welcome Arch |

Prices continue the ladder at 25,000–27,000 and 31,000–33,000. The server replays
each site's purchases from the exported catalog like every other monument.

## The Moon

The default camera looks down at the town, so a moon in the 3D sky would never be
on screen. New Hollow is therefore a small Moon chip beside water, food and
happiness. `moonSettlement(town)` in `src/data/moonSettlement.js` counts two
homesteads per elevator level plus one for every four modernization levels in a
supply era (the `moonSettlement` capability), up to 24. Each homestead is a gold
light that twinkles out of step; reduced motion keeps them still. Tapping the chip
opens the space elevator. In the 3D town the elevator's climbers ride the ribbon
up and down with supplies (a moving part like the watermill wheel, outside animal
collision). The settlement is presentation only: no coins, timers or failure.

## Rules kept

- No move limits, timers or puzzle changes; mine levels for these eras are a
  separate pass.
- Honours: the three eras join `NON_MILESTONE_ERAS`. A Through the Ages diamond
  rank ("Two Towns, One Sky") is reserved for the Twin Hollows era.
- The mine surface keeps Riverlight's lantern-lit works; each era adds its own portal
  crown (`sail-arch`, `dome-arch`, `homestead-arch` in `MineFutureArchitecture.js`),
  so every era transition visibly rebuilds the mine.

## Gallery

Completed towns from the `<era>-complete` demo fixtures (`npm run demo:eras`),
rendered in headless Chromium with SwiftShader at 1440 × 900.

The same old-town view, from Riverlight to Moonward:

![Riverlight old town](images/future-eras/00-riverlight-town.png)
![Skysail old town](images/future-eras/skysail-town.png)
![Stargazer old town](images/future-eras/stargazer-town.png)
![Moonward old town](images/future-eras/moonward-town.png)

The Skyward quarter beyond the railway:

![Skysail quarter](images/future-eras/skysail-quarter.png)
![Stargazer quarter](images/future-eras/stargazer-quarter.png)
![Moonward quarter](images/future-eras/moonward-quarter.png)

Each era crowns the mine portal in its own style:

![Skysail mine](images/future-eras/skysail-mine.png)
![Stargazer mine](images/future-eras/stargazer-mine.png)
![Moonward mine](images/future-eras/moonward-mine.png)

The space elevator beside the mine, and each finished town:

![Space elevator](images/future-eras/moonward-elevator.png)
![Skysail overview](images/future-eras/skysail-overview.png)
![Stargazer overview](images/future-eras/stargazer-overview.png)
![Moonward overview](images/future-eras/moonward-overview.png)

## Twin Hollows (2300)

The Moon is the new frontier. The town now looks after two places: Prospect
Hollow in the valley and **New Hollow** on the Moon. Both share one coin wallet
and a saved moonstone balance for optional monuments or sales. Moon buildings
never fail or decay, and their construction and resource production advance
through puzzle play, not a real-time deadline.

### Light homecoming on Earth

The era's `modernizes` capability lists the only valley buildings it modernizes:
the square, the main well and farm, the station, the space elevator and the
Moonpost. Every other building keeps its Moonward finish and counts as complete
(`modernizesInEra()` and `eraBuildingLevel()` in `TownEras.js`;
`SaveIntegrity::eraComplete()` reads the exported `modernizes` list). A new
homecoming hall stands in the garden district beside the blossom atelier. The
`twin` architecture reuses the homestead kit in softer silver-blue with teal and
gold twin lanterns and an arch carrying a little Earth and Moon; the square gets
the twin-globes fountain and the mine portal a homecoming gable.

### New Hollow

Ten required Moon buildings are ordinary `BUILDINGS` entries flagged `settlement: 'moon'`,
so offers, construction (completed puzzles), needs, saves, server validation and
shared projections all use the existing lifecycle. They have no valley lot:
`EARTH_BUILDINGS`/`MOON_BUILDINGS` in `data/town.js` separate the two, and the
valley renderer, footprints and labels skip Moon buildings.

| Building              | Effects (per level)   |
| --------------------- | --------------------- |
| Ribbon landing        | 4 visitors, 1 comfort |
| Settler domes         | 6 homes, 1 comfort    |
| Crater ice well       | 12 water, 1 comfort   |
| Earthlight greenhouse | 12 food, 1 comfort    |
| Willowkin garden dome | 2 visitors, 2 comfort |
| New Hollow commons    | 2 visitors, 2 comfort |
| Crater homesteads     | 6 homes, 1 comfort    |
| Moonstone workshop    | 2 visitors, 1 comfort |
| Rover barn            | 2 comfort             |
| Earthrise lookout     | 2 visitors, 2 comfort |

The workshop also produces saved moonstones for collection: 1 / 2 / 3 every
three completed puzzles, storing up to 10 / 20 / 30 at levels 1 / 2 / 3.
[Moonstones](moonstones.md) documents continuous production credits and sales.

Needs are shared: the valley's spare water and food go up the ribbon, so a
well-run valley lets the Moon grow. The era is complete when both are finished.

The Moon also hangs in the valley sky, a round image to the north-west above the
mine and the elevator that drifts across the sky as the camera turns. It shows
when sky is in view (a wide view, or tilted until the horizon shows) and carries
the homestead lights. Tapping it, or the Moon chip beside water, food and
happiness, opens the **Moon map** once Moon buildings are available (`TownMoonView.vue` inside `TownScene`, so shared-town
visitors see it too). `game/town/moon/MoonScene.js` is a small scene of its own:
a crater of lots (`MOON_LOTS`) on smooth rolling regolith with soft craters
(`moonHeight()`), a ring road, the ribbon arriving from the valley, a starfield,
settlers walking and rovers driving the ring, and an occasional meteor (still
under reduced motion). Earth is a painted, round image on a sprite (not a 3D
globe), half risen over the far hills; tapping it returns to the valley. The
valley pauses while the Moon is open, and the Moon view keeps its input from the
valley's camera. A lot button answers like a valley tap (`TownView.selectBuilding`):
it finishes ready construction, collects the moonstone workshop's stock or unveils a
finished monument level first, and otherwise opens the shared building details. Without WebGL
the map falls back to an SVG crater with the same buttons. `buildings/moon.js`
draws the Moon buildings (glass domes on ceramic drums, airlocks, gold foil,
solar fins), and `TownMoonBuilding.vue` draws them for cards and the fallback.

A completed Willowkin dome adds two Willowkin neighbors, rising to three at level
2 and four at level 3. They reuse the valley's mature Willowkin model, animation
and fitted space suit. Their trips use the settlers' public paths and hatch
transitions, with the dome as home and the Moon's low-gravity hop. An unfinished
first dome adds none; residents stay while an existing dome is upgraded. These
are ambient 3D residents, derived from completed buildings without new save data.
`testing/moon-willowkin.test.js` covers population, routes, model reuse and animation;
`testing/browser/moon-willowkin.cjs` checks live completion and upgrades at desktop
and phone sizes using the [Moon input check's Docker setup](#moon-input-check).

The optional **Saucer Pad** is an eleventh Moon building, unlocked after Ribbon
Landing level 1 and Rover Barn level 1. Its three levels use the shared Twin
Hollows prices (31,500 / 35,250 / 39,000 coins), construction, needs and save
contracts. The first level has a lit landing ring, beacon masts and service
hatch; level 2 adds fuel and cargo, and level 3 a freight canopy and dispatch
beacon. It adds comfort without increasing the settlement’s food or water demand.
It occupies `[15, -30]` with radius 6.4, away from the ring road and
other lots. Its public approach faces inward; the flight corridor climbs outward
to the north-east. There is a matching SVG illustration and letter home; each completed level
grants a saved moonstone.

Once the pad reaches level 1, `MoonSaucer.js` brings a shuttle onto its landing
circle. The 150-second visit approaches from high sky, hovers, settles on
extended legs, stays for 36 seconds, then lifts vertically and departs.
`SkySaucer.js` shares the valley's model, airport-era paint, folding legs and
sparkle wake/flash; Twin Hollows therefore keeps its Moonward craft. Reduced
motion parks it with the wake and dust off. The Moon's existing clock and frame
pacer drive everything; no flight state is saved and construction does not
enable visits until the first level is completed.

The pad explicitly sets `requiredForEraCompletion: false`, preserved by the
shared building factory and exported to the server. It never makes a completed
Twin Hollows save incomplete or gates future progression. Existing Moon buildings
keep their completion requirements and the era's modernization list stays fixed.
The footprint generator covers `EARTH_BUILDINGS` only; the Moon's shared lot radii
and approach geometry cover this pad. Honours version 5 adds the bronze Shuttle
Host rank for its first completed level. Its levels also count toward New Hollow
Pioneer; its building gifts count toward Lunar Keepsake Collector. These use the
shared building-level and lifetime-resource measures without changing earlier
shipped requirements.

`testing/moon-saucer.test.js` checks built visibility, palette fallback, grounded
feet within the octagonal pad, flight clearance against finished buildings,
road/path clearance, reduced motion and resource disposal.
`testing/browser/moon-saucer.cjs` captures the unbuilt pad, approach, touchdown,
take-off and close-ups with the render loop stopped. Run it with the Docker
browser setup of the [Moon input check](#moon-input-check) (substitute its
filename), with `PH_SCREENSHOT_DIR` set to an output directory (default
`/tmp/moon-shots/saucer`). `PH_CAPTURE_VIDEO=1` additionally
writes numbered PNG frames under `frames/`; encode them at 10 fps with ffmpeg
for an accelerated visit with the long parked interval shortened.

#### Moon input check

As in the valley, the Moon's camera gestures (`createTownControls`) and taps share one
surface, the canvas's parent, which also holds the lot labels and action buttons: a
drag from a label orbits, and a tap on one settles through the shared tap gesture
(keyboard activation still works). The header with **Back to the valley** sits outside
that surface. Moon input still reaches the document (Escape closes sheets, a press
unlocks audio); the valley's camera is covered while the Moon is open and its tap
gesture ignores the Moon view. The letters from New Hollow are in the Story tab, not
on the map. `testing/browser/moon-input.cjs` clicks and taps them with a mouse and
with touch, checks that no letters overlay is drawn, drags the orbit (from the canvas
and from a label), taps Earth and checks the valley never reacts. CI does not run
it. Run it after changing Moon input or its overlays, then stop the server:

```bash
docker run -d --rm --name hollow-moon-web --user "$(id -u):$(id -g)" -e HOME=/tmp -p 127.0.0.1:8192:8192 -v "$PWD":/app -w /app node:24-bookworm-slim npm run dev -- --host 0.0.0.0 --port 8192 --strictPort
docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/app -w /app mcr.microsoft.com/playwright:v1.55.0-noble sh -c 'npm i --no-save --silent --prefix /tmp/pw playwright@1.55.0 && PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright node testing/browser/moon-input.cjs'
docker stop hollow-moon-web
```

On the host network, Chromium drops in-flight module requests
(`ERR_NETWORK_CHANGED`) whenever another container starts, which leaves a blank page
and a timeout. If other containers are busy, replace `--network host` with
`--network container:hollow-moon-web` to share the server's own network.

`testing/browser/moon-labels.cjs` uses the same Docker browser setup. Substitute
that filename in the second command to check WebGL and SVG at 1440×900, 900×360
and 375×740 (a Twin Hollows town; `-e PH_MOON_ERA=hollow-rising` checks a later era's
map). It checks visible labels for overlap, screen bounds, attachment to
projected buildings, touch/keyboard selection, English/French text overflow and
finish icons that remain tappable with names hidden. Set `PH_SCREENSHOT_DIR` to
save captures. `testing/browser/town-label-parity.cjs` compares computed styling
in both real map components across sizes, languages and interaction states.

`testing/browser/mobile-town-layout.cjs` uses the same setup, after `npm run demo:eras`.
It checks both maps and the shared town at phone sizes in English and French: every
action target reaches its own place and a coin tap leaves TNT waiting, the Build sheet
never scrolls sideways and keeps its buttons, statistics and close button reachable, and
visitor notices clear the town menu, Moon header, shared-town caption and footer. Run it
after changing map overlays, notices or the Build panel.

Both maps use `TownMapLabel.vue` for the complete pill: inline name/status,
typography, colours, selection, focus, hover, press and responsive sizing.
`TownLabelLayout.js` keeps each name at its projected building and hides lower
priority names when they overlap or do not fit. Action targets never hide: overlapping
targets push apart just enough to be tapped separately. `TownLabels.js` supplies priority,
distant-detail and composited DOM movement. Selection and work take precedence;
routine names disappear at distant zoom and return when zooming in. They do not
move into vacant slots or change into dots. The Build tab still lists every lot,
and every 3D parcel remains tappable with labels on or off.

Map adapters supply projected coordinates and header/footer clearance. Moon SVG
projection accounts for the centred, letterboxed viewBox and uses the same layout.
Portrait framing preserves orbit and relative zoom. Action icons remain separate
from text and reserve their own space, so a hidden name never hides its finish or
collection button. Cinematics hide the controls.

`PH_TEST_ORIGIN` points the check at another server.

Each finished Moon building level grants **one saved moonstone**. The workshop
produces more for collection; stones can be sold or spent on the optional
Moonstone Garden in the valley and Moonrock Court on the Moon. Earthrise Plaza
uses coins. See [Moonstones](moonstones.md) for production, storage, continuous
play, prices and migration from the original cosmetic keepsakes. **Letters home**
remain cosmetic, one per finished Moon building, derived by `moonLetters()`
without a separate saved reward. Moon guests ride down the elevator: it is a
visitor transport like the train, boat and plane, publishing an arrival each
time a climber reaches the docks.

The Willowkin stay in the story: the garden dome raises the first Willowkin born
on the Moon, and the valley's Willowkin neighbors keep their walks.

Honours: Through the Ages gains its diamond rank, **Two Towns, One Sky**
(complete Twin Hollows, goal 29, introduced in honours version 3). Honours
version 5 adds New Hollow Pioneer, Shuttle Host, Lunar Keepsake Collector and
Landmark Patron, plus continuous-play families and shared gem, fusion and mine
mastery credit. Resource earnings and puzzle gems remain separate measures; see
[Town Honours](honours.md) for the fixed ranks and calibration.

![Twin Hollows in the valley](images/future-eras/twin-hollows-town.png)
![New Hollow on the Moon](images/future-eras/twin-hollows-moon.png)
![The Moon in the valley sky](images/future-eras/twin-hollows-sky-moon.png)

For current monument sites, designs and construction, see
[town personalisation](town-personalisation.md). The former-site captures have been retired.

## New Hollow Rising (2335)

The sixteenth era changes only the Moon. New Hollow outgrows its first ring: the crater floor
is cleared to the rim, a tram circles a second ring road and the first Moon-born children walk
to school. The valley keeps its Twin Hollows buildings; only the town square modernizes, for
its ring-roads fountain, and the valley's small touches (clothes, road inlay, sky saucer, mine
portal) wear the tram's livery.

### The wider crater

The level floor reaches radius 63 and the rim crest 75 (`MOON_FLOOR_RADIUS`, `MOON_RIM_RADIUS`
in `src/data/moonSettlement.js`). Every town sees it, Twin Hollows towns included. The first
eleven lots, their paths and their settlers' routes did not move.

- **Lots are one table.** `MOON_LOT_TABLE` gives each lot its place, pad radius, the public
  path from its hatch, which way it faces and the ring road its path joins. A new Moon
  building adds one entry.
- **Roads are data.** `MOON_ROADS` lists the ring roads (radii 20.5 and 45) and six spokes
  between them. The road mesh, the SVG map, crater scatter, path search and the settlers' walks
  all read it; settlers cross between rings by the nearest spoke (`moonRoadWalk`).
- **The outer ring** has sixteen slots on a circle of radius 55, one every 22.5° from 11.25°,
  so none sits on a spoke. Slot 13 stays empty under the saucer's flight line.
- **A lot belongs to its building's era.** `moonLotsShown(town)` lists the lots a town sees;
  a later era's lots have no pad, label or tap target, as the valley's future plots do.

### Twelve outer-ring buildings

Ten required and two optional, three levels each, at 33,750 / 37,500 / 41,250 coins.

| Building           | Per level             | Unlocks after            |
| ------------------ | --------------------- | ------------------------ |
| Ring Tram stop     | 4 visitors, 1 comfort | Ribbon Landing 1         |
| Dewfall Cistern    | 12 water, 1 comfort   | Ribbon Landing 1         |
| Orchard Vaults     | 12 food, 1 comfort    | Ribbon Landing 1         |
| Lantern Row        | 6 homes, 1 comfort    | Tram 1                   |
| Ring Market        | 4 visitors, 2 comfort | Tram 1, Vaults 1         |
| Crater School      | 2 visitors, 3 comfort | Lantern Row 1            |
| Earthview Terraces | 6 homes, 1 comfort    | Lantern Row 2, Cistern 1 |
| Expedition Garage  | 2 comfort             | Tram 2                   |
| Crater Inn         | 4 visitors, 2 comfort | Market 1                 |
| Starwatch Dish     | 2 visitors, 3 comfort | School 1, Garage 1       |
| Moonball Field     | 3 comfort, optional   | School 1, Market 1       |
| Crater Pond Garden | 3 comfort, optional   | Cistern 2, Vaults 2      |

Their 3D forms are in `src/game/town/buildings/moonRising.js` on the shared lunar kit
(`moonKit.js`), and their SVG drawings in `src/components/town/moonRisingDrawings.js`. Every
form stays on its octagonal pad, keeps its hatch and path clear and grows with each level
(`testing/moon-rising-art.test.js`). The Pond Garden stays lower than a settler, beside the
saucer's flight line.

### Moon modernization

Five first lots modernize, at 20,000 / 22,600 / 25,200 coins a step: the Ribbon Landing
(a terminal with a second berth and a tram halt), the Crater Ice Well (deep ice works), the
Earthlight Greenhouse (a double greenhouse), the Commons (a town hall) and the Rover Barn (a
rover depot).

- **Finishes only add.** `renderMoonBuilding(d, parent, kind, level, finish)` draws the building
  as built and then the pieces of its `finish`, `{ era, level }` (`moonFinishes.js`). The
  building, its hatch and its path stay as they were. The SVG drawing does the same
  (`finishDrawing`).
- **Offers** name what each step adds (`src/data/moonModernizations.js`): the new name and one
  line for each of three steps. A Moon building without an entry uses the era's own lines.
- **Supply.** The modernized ice well and greenhouse add 16 water or food per step
  (`moonWaterworks`, `moonFarm` in the era, read by `NEED_SOURCES`).
- **Rovers on the outer ring.** The finished rover depot sends two rovers round the outer ring,
  the other way from those on the inner ring (`outerRingRovers`).
- **Rovers give way to people.** A rover drives down the middle of its ring and walkers keep
  to the road's edges (`MOON_WALK_LANE`). It brakes for anyone in its strip, for a settler
  whose planned day or a touring VIP whose route (`moonVipAhead`) is about to take them
  across the road, and for a vehicle waiting ahead
  (`MoonRovers.js`); it never waits for someone it will already have passed. A rover that has
  not had to wait is exactly where its timetable puts it. `testing/moon-rovers.test.js`
  covers stopping, passing, queueing and the fallbacks.
- **The ring tram.** Once the Ring Tram stop is built, a tram runs laps of the outer ring on
  rails, one car at level 1 and two from level 2, and rests for eight seconds in front of the
  stop's platform on every lap (`MoonTram.js`). Nothing is parked at the stop, so there is never
  a second tram there. Its timetable is a pure function of the scene clock, on the outer rovers'
  lap, so it leaves its stop with a rover a quarter lap off either side. It drives the rovers'
  rules (`moonRoverAngle` with a `timetable` and a `length`): it gives way to people and to the
  vehicle in front, and at the stop it makes up whatever it lost, up to half its rest a lap, so
  it is never late for long. It keeps moving with reduced motion, as the rovers do.
  `testing/moon-tram.test.js` covers the timetable, the rest, giving way, the rovers and the
  clearances.
- **Moon-born children.** Once the Crater School stands, one child for each level of Lantern
  Row and the Earthview Terraces, up to four (`MAX_MOON_CHILDREN`), walks from home to the
  school door, spends the lessons inside and walks home (`moonChildPlan`). They set off one
  after another on one 200-second school day. They are settlers in the full suit, helmet and
  pack, drawn at the valley's child scale (`CHILD_SCALE`, 0.68) with strides as much shorter.
  A finished Moon commission whose outcome has `young: true` gets them after school, on their
  way home; no Moon commission does yet.
- **Strollers on the outer ring.** Once lots stand on the outer ring, up to four settlers walk
  it in both directions (`moonOuterStrollers`), so the long road is never empty. They are
  added after every other settler, whose days do not change.
- **Settlers are told apart.** `MOON_SETTLER_LOOKS` gives each settler a suit colour, a build
  and one piece of kit (an antenna, twin tanks, a helmet lamp, a satchel, a crest) on the
  shared skeleton; the build scales a frame inside the root, so the feet stay on the ground.
  A figure built without a look (VIP visitors, the unveiling crowd) is unchanged.

### Hollowborn Square

The era's optional moonstone monument site, on outer-ring slot 4 (`[-10.7, 53.9]`), between the
Orchard Vaults and the front of the crater. It celebrates the first children born under
Earthlight and costs 20 / 30 / 40 / 50 / 60 moonstones a level, like Moonstone Garden and
Moonrock Court. It faces the usual camera; its public path leaves the back of the square for the
outer ring (`MOON_SITE_PATHS` and `moonSiteRoute` in `src/data/moonSettlement.js`), drawn on
both maps once the site opens. The first view of the Moon frames the inner town, so the player
pans down to see it. Three designs develop over the five levels on a moon-rock octagon
(`moon/MoonHollowbornLandmarks.js`): the **Silverbough Grove** (an elder silver tree with
moonstone fruit, then saplings, benches and lamps, an arbour and a turning crown of fruit),
the **First Bell Tower** (a bell in a plain frame, then the tower, a swinging bell and an
Earth-phase dial, two porches and a moonstone spire) and the **Moonstone Carousel** (a deck of
little rovers, then a canopy, the ride turning, comets and a fence, and a crown). The names are
original. `testing/hollowborn-square.test.js` covers the site, its path and its art;
`testing/browser/hollowborn-square.cjs` taps and photographs every design at levels 1, 3 and 5
in WebGL and SVG, at 1440×900 and 375×740 (same Docker setup as the Moon input check, with
`PH_SCREENSHOT_DIR` for pictures).

### The wandering pair

From this era a raccoon on its hind legs and its Willowkin stroll the valley or New Hollow,
moving each time a puzzle is completed. Finding them pays saloon takings, as the space helmet
does. They are the second definition of the shared hidden-find contract
([architecture guide](era-architecture.md#hidden-finds)).

### The era cinematic

Every new building stands on the Moon, so the era cinematic hands over to the Moon map when it
ends (`eraSettlement` in `src/game/town/TownEventSettlement.js`). Honours: Outer Ring Builder
(1, 15 and 30 of 36 outer-ring levels); see [the honours guide](honours.md).

## The Quiet Signal (2370)

The seventeenth era. A black stone stands beyond the far rim of the crater, where there was
only dust. A neighbourhood grows round it to listen, to understand and to answer. The tone is
sincere: no jokes. Nobody learns who made the stone, or what it is to the Willowkin.

### The Far Rim

`MOON_DISTRICTS.farRim` is new ground beyond the rim: a level hollow of radius 36 round
`[34.5, -93.8]`, a ring road of radius 16 and one straight road from the end of the outer
ring's 315° spoke, across empty slot 13. The centre lies on the line from the default camera
to the risen Earth, so the road, the stone and Earth stand one above the other in the first
view of the Moon.

- **Gated by the era.** `moonHeight(x, z, districts)` takes the districts a town has opened
  (`moonDistrictsShown`). Before the era a town sees the rim and hills as they were, with no
  district, lot, label or site. `testing/fixtures/moon-crater-snapshot.json` pins the crater's
  lots, paths, ground, settlers and saucer line.
- **Lots** stand 26.5 from the stone and face it. Nothing stands inside the ring road, and the
  side toward Earth stays empty. The Signal Terrace is on the sight line and stays under 3.2
  high.
- **Walking.** A lot's path joins its district's ring. Between the district and the crater,
  settlers take the district's road to the outer ring and go on by the crater's rings and
  spokes.
- **In the era only:** in portrait the haze moves back with the camera, so the district is not
  lost in it, and the sun's shadows follow the camera's target into the district.

### The Quiet Stone

One black slab, 5.2 wide, 11.7 high and 1.3 deep (1 : 4 : 9 on its side), unlit and unfogged:
the same black from every distance. It is a fixed landmark of the district, not a building or
a monument site. It has no price, level or upgrade, and it gates nothing. It has no label
until it is tapped; then its label shows its name and one line that follows the story. A tap
never moves the camera.

### Buildings

Six required and one optional, at 36,000 / 39,750 / 43,500 coins. The town square (its still
pool) and the Starwatch Dish (the Stonewatch Dish, with a second dish turned to the stone)
modernize at 21,600 / 24,200 / 26,800.

| Building              | Per level             | Unlocks after                     |
| --------------------- | --------------------- | --------------------------------- |
| Listening House       | 2 visitors, 3 comfort | Ribbon Landing 1                  |
| Stillwater Basin      | 14 water, 1 comfort   | Ribbon Landing 1                  |
| Tonewood Conservatory | 14 food, 1 comfort    | Ribbon Landing 1                  |
| Far Rim Homes         | 6 homes, 1 comfort    | Listening House 1                 |
| Resonance Workshop    | 2 visitors, 2 comfort | Listening House 1, Conservatory 1 |
| Signal Terrace        | 4 visitors, 2 comfort | Workshop 2, Far Rim Homes 1       |
| Pattern Garden        | 3 comfort, optional   | Conservatory 2, Stillwater 1      |

At level 3 the required six add 42 residents and visitor places, 42 water, 42 food and 30
comfort: the era carries itself. Forms are in `buildings/moonSignal.js`, drawings in
`moonSignalDrawings.js`. Dishes follow the stone, and instrument lamps swell every 91 seconds
with one ring on the basin; this rests with reduced motion.

The Far Rim's homes add suited settlers, and a Willowkin walks out from the homes, the
conservatory, the garden and the workshop. They keep to the district. Nobody steps inside the
terrace: visitors stand at its marker and face the stone (`gather` in the lot table).

### Voyagers' Court

An optional monument site beside the way to the stone, apart from it. Three designs, each
developed over the five monument levels on an octagonal base in moon-white, navy and gold
(`moon/MoonSignalLandmarks.js`): the **Steady Lens Pavilion** (one steady red lens in a dark
panel, then instrument wings, memory stacks and a lantern), the **Twin Wheel Station** (one
wheel, then a second as an open frame, clad and turning, then the docking structure) and the
**Ivory Work Pod** (a round pod over a crystal sample, then its two arms, lights, a bay hoop
and sample cases). The names are original.

### The story and the finale

The story is read from building levels (`src/data/quietSignal.js`); nothing new is saved.
Two characters sign the letters in the Story tab: **Osier**, a Willowkin who keeps the orchard
vaults, and **Maren Voss**, a human instrument maker.

| Stage      | Reached when                     | What the letters say                                 |
| ---------- | -------------------------------- | ---------------------------------------------------- |
| Arrival    | The era begins                   | The greenhouse instruments pulse together            |
| Listen     | Listening House 1, then 2        | A pulse every 91 seconds; a long repeating pattern   |
| Understand | Listening House 2 and Workshop 1 | The pattern matches the valley's crystal seams       |
| Answer     | Signal Terrace 1, then 2         | Answer in the same shape; a resonator per family     |
| Answered   | Signal Terrace 3                 | Osier and Maren send it; the ribbon and the star map |

The finale is the Signal Terrace's last level. A thin ribbon of light runs from the stone's
foot along the sight line toward New Hollow, and stars appear in the ground beside it with one
path drawn through them (`MoonDistricts.js`, `starMap`). It draws itself once, over seven
seconds, if the Moon is open when the level is finished, and then stays. With reduced motion it
is simply there.

Honours: Far Rim Listener (1, 9 and 18 of 21 Far Rim levels); see
[the honours guide](honours.md). `testing/quiet-signal.test.js` covers the district, the
stone, the paths and residents, the story, the art and the move from New Hollow Rising.

## The Starward Passage (2405)

The eighteenth era. Juniper Ames, one of the Crater School's first pupils, has named every star
in the stone's map except the last: an empty patch of sky that something dark crosses once a
year. New Hollow clears the highlands east of the crater and builds a ship to go and look.

**Departure Sound** (`MOON_DISTRICTS.departureSound`) is a harbour round a copper cradle, on
ground that turns from slate to deep blue. Its lots face the cradle; the ring and the gating are
those of the Far Rim. The valley keeps its Twin Hollows buildings and gains small touches: a
brass star compass on the town square, a compass set into the road and wayfarers' coats.

| Building          | Per level             | Unlocks after                      |
| ----------------- | --------------------- | ---------------------------------- |
| Chart house       | 2 visitors, 2 comfort | Signal Terrace 3                   |
| Condenser field   | 16 water, 1 comfort   | Signal Terrace 3                   |
| Provision gardens | 16 food, 1 comfort    | Signal Terrace 3                   |
| Navigators' row   | 6 homes, 1 comfort    | Chart house 1                      |
| Sail loft         | 2 visitors, 2 comfort | Chart house 1, Provision gardens 1 |
| Departure berth   | 6 visitors, 3 comfort | Sail loft 2, Navigators' row 1     |
| Kite observatory  | 3 comfort, optional   | Chart house 2, Condenser field 1   |

New levels cost 38,250 / 42,000 / 45,750 coins; the town square modernizes at 23,200 / 25,800 /
28,400.

## The Returning Spring (2440)

The nineteenth era, and the end of the story so far. The Wayfarer comes home towing a ring of
glass rooms, dark for longer than anyone can measure. In the last one a seed is still warm. Who
planted along the stone's path stays open; the letters say only that they were gardeners.

**Glasswater Vale** (`MOON_DISTRICTS.glasswaterVale`) is a sheltered vale west of the Far Rim. It
opens grey and still, and turns green, with open water, as it is built.

| Building       | Per level             | Unlocks after                   |
| -------------- | --------------------- | ------------------------------- |
| Receiving dock | 4 visitors, 1 comfort | Departure berth 3               |
| Mist terraces  | 18 water, 1 comfort   | Departure berth 3               |
| Seed kitchen   | 18 food, 1 comfort    | Departure berth 3               |
| Garden homes   | 6 homes, 2 comfort    | Receiving dock 1                |
| Seed archive   | 2 visitors, 2 comfort | Receiving dock 1, Terraces 1    |
| Grafting hall  | 2 visitors, 2 comfort | Seed archive 1, Seed kitchen 1  |
| First grove    | 4 visitors, 3 comfort | Grafting hall 2, Garden homes 2 |
| Firefly walk   | 3 comfort, optional   | Mist terraces 2, Seed kitchen 2 |

New levels cost 40,500 / 44,250 / 48,000 coins; the town square modernizes at 24,800 / 27,400 /
30,000. The **mist terraces** are a stepped glasshouse: each level glazes and plants one more
step, and level 3 crowns it with a tree under a dome.

### Living districts

`districtLife` (`src/data/starward.js`) gives each district a value from 0 to 1, read from
building levels, so nothing new is saved. Building brings the first 40% of its plants and colour;
its milestone brings the rest: star glass round the Sound when the ship sails, reeds, fans and
cloud caps in the Vale when the First Grove opens. `MoonFlora.js` draws each kind as one instanced
mesh. The plants glow by their baked colours, not by lights, stay off every pad, path and road,
and answer no tap.

### Three milestones

These are the only Moon buildings with a cinematic. Each plays once, through the shared
presentation timeline (`townPresentations.js`, `MoonMilestones.js`), and can be skipped, watched
again from the Story tab (Great days of New Hollow, `replay: true`) and seen as still pictures
with reduced motion. A scene looks toward the far-off ship at a point near the camera: a focus
beyond the rim would be lifted over the hills between, and the camera with it.
`testing/moon-milestones.test.js` plays each one frame by frame and fails on a jolt.

| Scene                   | When              | What changes for good                                       |
| ----------------------- | ----------------- | ----------------------------------------------------------- |
| The Wayfarer sets sail  | Departure berth 3 | The cradle stands empty with its lamp lit; a light orbits   |
| The Wayfarer comes home | Receiving dock 1  | The nursery ring rests on the dock, the ship at its mooring |
| The Returning Spring    | First grove 3     | The Vale wakes; a green star joins the stone's map          |

### Moonstone sites

Mariners' Reach (Meridian Arch, Sail Garden, Star Compass) and the Garden of Departures (Seed
Pavilion, Glass Fern, Rain Arch) use the five-level moonstone schedule of the earlier sites. They
are optional.

Honours: Passage Builder, Keeper of Spring and Two Horizons ([the honours guide](honours.md)).
Each era also brings the valley an animal, the passage tern and the spring sheep, and gives the
Willowkin a spyglass or a seedling to carry. The letters arrive in one order whichever way the
player builds: each one's moment implies every earlier one's.

`testing/starward-eras.test.js` covers the districts, buildings, letters, milestones and
residents, and `testing/browser/moon-milestones.cjs` plays the three scenes in the browser.

## Commissions (release 1.3.0)

Beyond the eras, a settlement can ask for something. A commission's letter offers three
permanent outcomes; the player chooses one, pays 2M coins in five stages of 400,000, each built
over the shared seven completed puzzles, and residents then use the result. Commissions are
optional, open at a finished building level (or once another commission stands) and never gate
an era, a puzzle or a reward.

| Site                    | Map    | Era               | Opens                                    | Outcomes                                              |
| ----------------------- | ------ | ----------------- | ---------------------------------------- | ----------------------------------------------------- |
| Earthlight Conservatory | Moon   | Twin Hollows      | Earthlight Greenhouse 3                  | Earthlight Orchard, Crystal Nursery, Bakehouse        |
| Homecoming Commons      | Valley | Twin Hollows      | Homecoming Hall 3                        | Story Hall, Bandstand, Wild Meadow                    |
| Willowkin Glade         | Valley | Twin Hollows      | Either commission above has a paid stage | Seedling Grove, Lantern Orchard, Story Tree           |
| Schoolyard Court        | Moon   | New Hollow Rising | Crater School 3                          | Lamplit Library, Little Planetarium, Earthview Studio |
| Crew Yard               | Moon   | New Hollow Rising | Expedition Garage 3                      | Crew Canteen, Mapmakers' Hall, Little Rover Track     |

Honours: Commissioner (bronze 1 and silver 2 over the first two sites, gold 3 and diamond 5
over all five). The contract and how to add a commission are in
[era architecture](era-architecture.md#commissions).
