# Town rendering performance log

Record of the mobile town rendering work started from
[issue #54](https://github.com/Starbugstone/Prospect-Hollow/issues/54) (September 2026). Each entry
lists what changed, where, and how to revert it. None of these changes affect gameplay, rewards or
the unlimited-moves rule; they only change how the 3D town prepares and draws the same scene.

## Reverting

Each batch is one commit on `preprod`. To undo a whole batch:

```sh
git revert <commit>
```

Revert newer batches first if both need to go, because Batch A builds on the profiler added in
commit `3605833`. The per-change notes below name the functions involved, for undoing one change by
hand while keeping the rest.

## Commit `3605833`: construction stutter (issue #54)

| Change                                     | Where                                                                                                                  | Effect / revert note                                                                                                                                                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build a layout-changing reveal once        | `TownDiorama.changeTown()`, `update(…, prepared)`, `discardPendingUpdate()`                                            | The site-check building (`prepared`) uses catalog footprints (`plotFootprints()`) and is adopted by the full rebuild instead of being built twice. Revert: call `geometryFootprints(probe)`, `clearGroup(probe)` and drop `prepared`. |
| Interruptible completion settlement        | `TownDiorama.batchWork()`, `finishConstruction()` `settle()`                                                           | Batching yields per mesh/material; statics, animals and actors run in separate scheduler slices.                                                                                                                                      |
| Incremental static batching                | `TownStatics.syncWork()`, `prepare()`, `commit()`, `place()`                                                           | Batch preparation is read-only and yields per mesh; the scene changes only at commit.                                                                                                                                                 |
| No duplicate completion render during drag | `finishConstruction()`                                                                                                 | Skips the immediate `render()` when a camera frame is already pending.                                                                                                                                                                |
| Cache MSAA follows the render tier         | `TownRenderQuality.cacheSamples` (getter), `TownFrameCache.setSamples()`, `tick()`                                     | A tier demotion also lowers the offscreen sample count.                                                                                                                                                                               |
| Part keys serialized once                  | `constructionParts(group, keys)`, `TownConstruction(…, keys)`                                                          | Optional `keys` map; omitting it restores the old double serialization.                                                                                                                                                               |
| Narrower scenery invalidation              | `TownScenery.update()`                                                                                                 | Roads follow built plots only at road level 2+; power follows them only with overhead wires. `update()` now returns the rebuilt entry ids.                                                                                            |
| Fresh scenery on the incremental path      | `TownDiorama.refreshScenery()`, `tryActivatePlot()`; `sceneryObstacles()` and `navigationOwner` in `TownNavigation.js` | A first opening refreshes changed roads/power, their navigation obstacles (owner `scenery:<id>`) and service drops immediately. Previously they stayed stale until a later full rebuild.                                              |
| Construction timings                       | `src/game/town/TownProfiler.js`, `prospectDebug.townTimings()`                                                         | Bounded, production-safe phase timings and browser long tasks.                                                                                                                                                                        |

Tests: `testing/town-construction-stutter.test.js`.

## Batch A commit `190bb66`: steady-frame and swap hotspots

Found with a headless-Chromium profile of a fully upgraded industrial town (phone viewport, 4× CPU
slowdown). See "Measurements" below.

| Change                                 | Where                                                                                                                                                                                      | Effect / revert note                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1. Freeze static matrices             | `freezeStatic()` in `TownStatics.js`, called from `TownStatics.place()`                                                                                                                    | Batched static roots (plots, scenery, landscape, service drops) stop recomposing matrices on every render. Animated subtrees are skipped and keep updating. Anything that later moves a batched static root must re-enable `matrixAutoUpdate`/`matrixWorldAutoUpdate` (nothing does today). Revert: remove the `roots.forEach(freezeStatic)` line. |
| A2. Incremental navigation index       | `TownNavigation.replaceOwner()`, `index()`, `unindex()`, `forgetDetours()`, `detour()` `remember()`                                                                                        | Only the changed owner's cells are re-indexed (numeric cell keys). Cached detours are dropped only if their search area overlaps a changed footprint. Re-registering identical footprints (a reveal completing) updates labels in place without a revision change. `reindex()` still does a full rebuild.                                          |
| A3a. Cached service-drop preparation   | `TownStatics.pieces`, `prepare()`, `prunePieces()`; `userData.staticContainer` in `addServiceDrops()`                                                                                      | The drop container keeps one batch, but each drop's prepared geometry is cached, so a swap only prepares the changed drop before merging. Revert: remove `staticContainer` from `addServiceDrops()`.                                                                                                                                               |
| A3b. Bounded wire probing              | `withSurfaces()`, `surface()` in `TownEvolution.js`                                                                                                                                        | Double-sided materials are set once per building, and wire sections outside the building's bounds skip ray casts. Results are identical.                                                                                                                                                                                                           |
| A4. Labels move without Vue re-renders | `src/game/town/TownLabels.js`; `TownScene.vue` (`anchors` is a `shallowRef`, `labelElements`, `actionElements`)                                                                            | Camera frames write `left`/`top` directly. Vue re-renders only when a label's or action icon's visibility changes. Revert: make `anchors` a `ref` and assign `anchors.value = positions` in the label callback.                                                                                                                                    |
| A4b. VIP name-tag updates              | `drawCameraInset()` in `TownInset.js`                                                                                                                                                      | The inset overlay is re-emitted only when the name tag moves by at least 0.5%.                                                                                                                                                                                                                                                                     |
| A5. Phone-readable frame statistics    | `townFrameStats()` and frame hooks in `TownProfiler.js`; hooks in `TownDiorama.tick()`/`render()`/`projectLabels()`, `TownFrameCache.render()`, `TownActors.update()`, `drawCameraInset()` | `await prospectDebug.townFrameStats(5)` reports per-phase milliseconds, draw calls, triangles, frame intervals, long tasks and render settings. Hooks cost one check when not collecting.                                                                                                                                                          |

Tests: `testing/town-render-hotspots.test.js`.

## Measurements

Headless Chromium draws WebGL on the CPU (SwiftShader) and the profile used a 4× CPU slowdown on a
dev build, so frame rate and GPU cost are not representative. Treat the milliseconds as relative.
Consecutive runs varied by roughly 10–20%.

| Scenario (industrial town, 4× slowdown) | Before  | After   |
| --------------------------------------- | ------- | ------- |
| Foreground render, camera drag (mean)   | 7.0 ms  | 5.8 ms  |
| Static cache render, camera drag (mean) | 7.7 ms  | 6.5 ms  |
| Camera frame `render()` (mean)          | 18.4 ms | 16.4 ms |
| Vue runtime share of a camera drag      | 2.4%    | 1.1%    |
| Construction activation (`activate`)    | 149 ms  | 84 ms   |
| `navigation.replaceOwner` at activation | 42.7 ms | 9.9 ms  |
| `navigation.replaceOwner` at completion | 41.3 ms | 1.7 ms  |
| Static batching at activation           | 28.9 ms | 10.4 ms |

About 1,330 of the town's 2,724 scene objects are now frozen. The rest are characters, animals and
vehicles, which must update every frame, so A1 gained less than the measured upper bound of skipping
all matrix work. `refreshServiceDrops` stayed at about 20 ms in this scenario: its remaining cost is
ray casting against the rebuilt building itself.

## Batch B: matrices, terrain and actor buffers

| Change                                        | Where                                                                                                                                    | Effect / revert note                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. One matrix update per drawn frame          | `TownDiorama` constructor (`scene.matrixWorldAutoUpdate = false`), `drawFrame()`; `TownActors.update(scene)`; `TownPresentation.frame()` | `drawFrame()` updates world matrices once, then the static cache, foreground and inset renders reuse them. Character instancing skips its own per-root update for roots in the scene. Anything that renders `d.scene` must go through `drawFrame()`. Revert: remove the constructor line and the two `drawFrame()` lines, and restore `actorRenderer.update()` before `drawFrame()` in `tick()`/`render()` and in `TownPresentation.frame()`. |
| 2. Graded terrain with a local millrace patch | `landscapeGeometry()` in `TownMillrace.js`                                                                                               | 1.25-unit cells inside ±62.5, 2.5 to ±95 and 5 to ±130. The 0.2-unit millrace lines form a local patch whose border vertices are shared with fan-triangulated neighbors (crack-free), instead of full-map strips. The ground mesh drops from 116k to 43k triangles; the shaft opening, the channel and all walkable areas keep the same detail. Revert: restore the previous `landscapeGeometry()` (tensor `PlaneGeometry`).                  |
| 4. Incremental actor instancing               | `TownActors.rebuild()`, `bucket()`                                                                                                       | Buckets keep their `InstancedMesh` (and GPU buffers) while their parts fit, with 25% headroom; only overflowing or removed buckets are recreated. Revert: call `this.clear()` at the start of `rebuild()`.                                                                                                                                                                                                                                    |

Tried and dropped: an exact triangle grid for service-drop wire probing. Building the grid cost more
than the few rays it saved (6.7–9.1 ms against 3.7–4.1 ms per drop), so wire probing keeps three's
ray casting with the Batch A bounds check.

Tests: `testing/town-render-hotspots.test.js` (actor buffers, one matrix update per frame, terrain
seams and coverage).

Interleaved A/B in one page (industrial town, no CPU slowdown, loaded machine):

| Measurement                          | Before     | After      |
| ------------------------------------ | ---------- | ---------- |
| Camera-frame `render()` (mean)       | 7.0 ms     | 5.1 ms     |
| `rebuildActors()` (mean, 30 buckets) | 4.6 ms     | 2.8 ms     |
| Render right after an actor rebuild  | 7.4 ms     | 6.9 ms     |
| Static triangles per full render     | 415,758    | 340,394    |
| Landscape batch triangles            | about 208k | about 135k |

Before/after screenshots of the overview, far horizon, low horizon, millrace and mine views showed
the same terrain; pixel differences came from villagers, water animation and a VIP arrival.

## Batch C: returning from the mine

Leaving the mine advances every construction project at once, so several plots change their
scaffolding together. `changeTown()` only swapped a single changed plot incrementally; two or more
fell back to the full `update()`, which rebuilt every plot and service drop synchronously inside the
tap and then re-planned every villager and animal route for several seconds.

| Change                                       | Where                                                                                                                                   | Effect / revert note                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C0. Multi-plot swaps, one per frame          | `TownDiorama.changeTown()` (`plotQueue`), `tryActivatePlot()`, `plotsPending()`; `setMotion()` and `tick()`                             | Same-layout changes to several non-mine plots are queued and swapped by `tick()` one per frame, after the current town is back on screen. Only villagers whose routes cross a changed plot are re-planned. A building the player finishes goes last so no later swap cuts its reveal short. A newer town change or a full `update()` clears the queue. Revert: restore the `changed.length === 1` condition and remove `plotQueue`. |
| C0b. Purchases once per town, not per second | `buildingIndicators(…, purchases)` in `TownRules.js`; `townPurchases` in `TownScene.vue` (the SVG `TownMap.vue` has since been removed) | The one-second collection clock only re-checks collection cooldowns; the upgrade offers for every building are computed when the town changes. Revert: drop the `purchases` argument at both call sites.                                                                                                                                                                                                                            |
| C4. Resumable dog and cat street routes      | `streetRoute()` in `TownAnimals.js`; `planSteps()`, `routeSteps()` in `animalNavigation()` (`TownAnimalSpace.js`)                       | The town-wide dog and cat loop was one uninterruptible plan when animals re-settled after a swap. It now yields after each navigation and animal detour step; `plan()`/`route()` run the same steps to completion. Revert: make `streetRoute()` a plain function calling `nav.route()`/`nav.plan()`.                                                                                                                                |
| C5. Animal routes kept across swaps          | `keptRoute()` and `d.animalRoutes` in `TownAnimals.js`; `routeClearSteps()` in `animalNavigation()`                                     | Each ground animal route (dog, cat, hens, fox, raccoon) is cached under what it connects. When animals re-settle after a swap, a cached route is reused if every point is still clear and every leg still open in the rebuilt animal space; only blocked routes are planned again. The cache resets with the era. Revert: call the planners directly instead of `route(key, …)` in `populateAnimals()`.                             |

Tests: `testing/town-construction-stutter.test.js` (several advancing projects, a finished building
among them, a superseded queue, purchases passed once); `testing/town-animals.test.js` and
`testing/town-animal-clearance.test.js` cover the animal routes, including kept and re-planned
routes after a change.

Headless Chromium, phone viewport, 4× CPU slowdown, motor-age town with three projects advancing
after a mine run; main-thread tasks from the tap onward:

| Measurement                       | Before                        | After                              |
| --------------------------------- | ----------------------------- | ---------------------------------- |
| Tap back to the village           | 1,326 ms (full rebuild)       | 217 ms                             |
| Plot changes                      | inside the tap                | 3 frames of about 200–250 ms       |
| Villager and animal re-planning   | seven tasks of 100–350 ms     | route repair tasks under 160 ms    |
| Longest task after the tap        | 1,326 ms                      | about 230 ms (one plot swap frame) |
| Dog/cat street route              | one 432 ms task (after C0)    | steps of at most 104 ms (C4)       |
| Animal route planning after swaps | every ground route re-planned | none when no route is blocked (C5) |

## Tomorrow City (PR #56) against these changes

The rounded era uses the same pipeline, so every change above applies without era-specific code:
rounded buildings are static plot batches (frozen by A1, one matrix update per frame from B1),
Tomorrow plots use the generated footprint catalog (the swap paths never fall back to provisional
geometry), and the new people/animal parts reuse existing geometries so B4 instancing keeps them
in the existing buckets. Only the space dog's transparent helmet adds one instanced bucket.

Headless Chromium, phone viewport, complete towns, camera orbiting, 25 s warm-up, three
interleaved runs each (loaded machine; compare ranges, not single values):

| Measurement                  | Connected City | Tomorrow City   |
| ---------------------------- | -------------- | --------------- |
| Plots                        | 55             | 58              |
| Static triangles             | 307k–312k      | 295k–297k       |
| Static draw calls            | 89–94          | 96–99           |
| Foreground draw calls (mean) | 116–124        | 103–107         |
| Camera-frame `render()` mean | 6.0–11.1 ms    | 6.5–9.0 ms      |
| Provisional plot footprints  | 0              | 0               |
| Frozen static meshes         | all            | all (583 / 583) |
| Long tasks while orbiting    | 0–2            | 0               |

The extra static draw calls come from the three new Tomorrow plots; per plot, rounded buildings use
no more materials than the Blender shells (`testing/tomorrow-era.test.js`).

## On-device checks for preprod

1. Orbit and zoom the town, then run `await prospectDebug.townFrameStats(5)` while dragging. Compare
   `phases.render`, `phases.foreground` and `frames.p95` with a run on the previous build if needed.
2. Complete an ordinary upgrade and one that unlocks plots (for example Home level 2), then read
   `prospectDebug.townTimings()`. Look at `activate`, `settle-*` and `longTasks`.
3. With two or more buildings under construction, finish a mine level and return. `town-change`
   should show `path: "swap"` with every advanced plot, followed by one `activate` per plot.
4. Visual checks: buildings, roads, power wires and service drops sit in the right places; tapping a
   building still selects it; labels and action icons follow the camera and appear or hide correctly;
   villagers walk around newly built buildings.

## October 2026 review: puzzle, village UI and asset pipeline

None of these change gameplay, rewards or the unlimited-moves rule.

| Change                                   | Where                                                                             | Effect                                                                                                                                                                                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Levels generated on demand               | `levelConfig(id)` in `LevelGenerator.js`; `currentLevel` getter in `gameStore.js` | Startup no longer builds all 402 levels (measured about 250 ms on a desktop CPU and 2.7 MB of reactive state). Each level is seeded on its own, so `testing/level-config.test.js` checks every id against the full list.                               |
| Plain puzzle data                        | `src/stores/game/boardData.js`; engine calls in `moveResolution.js`               | The board and tiles are plain arrays replaced on commit. The hint search measured about 20× faster than through Vue proxies (2 ms vs 40 ms average over all levels).                                                                                   |
| One move lifecycle                       | `runMove()` / `showResolution()` in `moveResolution.js`                           | Swaps, powers and shuffles share input locking, animation and settling; every move commits its resolved tiles after its animation.                                                                                                                     |
| Whole-second run clock                   | `syncRunClock()` in `gameStore.js`                                                | The HUD re-renders once per second instead of ten times; rewards still read the exact clock.                                                                                                                                                           |
| Badge glyph cache                        | `TextGlyphs.js`, `drawTileOverlay()`                                              | Layer counts, ❄, arrows and ✓ reuse one small texture per label instead of a Phaser `Text` (own canvas and upload) per tile change.                                                                                                                    |
| Gem sprite pool                          | `createGem()` / `releaseGem()` in `BoardAnimator.js`                              | Cleared gems are hidden and reused by refills instead of being destroyed and recreated.                                                                                                                                                                |
| Incremental board redraw                 | `drawCells(indices)`, `updateTiles()`                                             | A cascade step redraws only the cells it changed; the board outline is redrawn only when the shape changes.                                                                                                                                            |
| Still-board sleep                        | `BoardLoop.js`, `isAnimating()`                                                   | With no tweens, particles, sprite animations, shakes or held pointer, the Phaser loop sleeps; input or any redraw wakes it. Moves still render at full refresh rate.                                                                                   |
| One-second clock out of the village view | `provide('townClock')` in `TownView.vue`; `indicators` in `TownScene.vue`         | TownView no longer re-renders every second, and the scene's labels re-render only when an action appears or disappears.                                                                                                                                |
| Composited labels                        | `labelBox()` / `placeLabels()` in `TownLabels.js`                                 | Labels and action icons move with the `translate` property in pixels, so camera frames no longer lay out the page; a moving VIP name tag no longer re-renders the scene.                                                                               |
| Shared purchase offers                   | `openOffers()` in `TownRules.js`                                                  | The free-first-project check runs once per town instead of once per building, and both purchase lists share one pass.                                                                                                                                  |
| Inset at 30 Hz below the high tier       | `drawCameraInset()` in `TownInset.js`                                             | On medium/low tiers the incident or VIP inset redraws the town into a small offscreen image at 30 Hz and shows it every frame; the high tier keeps drawing it every frame.                                                                             |
| Per-root actor visibility                | `shownRoots()` in `TownActors.js`                                                 | Visibility is checked once per villager instead of walking every part's ancestors, only used instances are uploaded, and roots outside the given cameras' views can be skipped.                                                                        |
| Packed binary meshes                     | `scripts/split-mesh-catalogs.mjs`, `assets/meshChunks.js`                         | Mesh chunks are Float32/Uint16 binary (identical GPU data), gzip-packed at build time (2.1 MB for every family) and inflated with `DecompressionStream`, instead of JSON text decoded into JS arrays (about 110 ms on a desktop CPU for every family). |
| Save metadata cache                      | `activeMeta()` in `townStorage.js`                                                | Status displays read metadata parsed once per stored save instead of re-parsing the whole save after every change; a save skips its second full read of storage.                                                                                       |

## October 2026 review: the 3D town (TownDiorama split)

| Change                     | Where                                                                                                                                        | Effect                                                                                                                                                                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 60 fps on any display      | `TownFramePacer.js`, `tick()`                                                                                                                | Frames are due on a fixed 60 Hz grid instead of "15.7 ms after the last frame", which held 75/90/144 Hz screens at 37/45/48 fps. The quality sampler reads a four-frame average, so those screens can recover a lowered tier.                                      |
| Sign atlas                 | `TownSignAtlas.js`, `TownPrimitives.sign()`, `TownStatics.composeSigns()`                                                                    | Every visible sign on an atlas page draws as one mesh instead of one draw call and one 512×128 texture per sign.                                                                                                                                                   |
| No second plot batch       | `TownStatics.place()` / `hideSources()`                                                                                                      | Plots are no longer merged per material before static batching. Batched source meshes move into one hidden group per root: the renderer skips them with one check, while picking, bounds, wire probing and the animal planner still use the real meshes.           |
| Villager culling           | `TownActors.shownRoots()`, `drawFrame()`                                                                                                     | Villagers outside the camera's view are left out of the instances (all are kept while the event inset shows another part of the town).                                                                                                                             |
| Allocation-free crowd grid | `LocomotionGrid` in `TownLocomotion.js`                                                                                                      | Numeric cell keys, one agent rebuild per frame, and in-place candidate checks replace per-agent strings, generators, Sets and spread arrays.                                                                                                                       |
| Label projection           | `TownLabelProjection.js`                                                                                                                     | Scratch vectors instead of clones, label ranks computed once per frame, the villager tag checks its parent instead of scanning the world, and mouse hover is evaluated once per frame.                                                                             |
| Diorama split              | `TownPrimitives`, `TownPeople`, `buildings/frontierParts`, `TownPlots`, `TownCamera`, `TownLabelProjection`, `TownPopulation`, `TownWalkers` | TownDiorama went from about 2,600 to about 700 lines; it keeps thin delegating methods. The full rebuild and the in-place swap share one rotor attachment (the swap had skipped the rotor's animal bounds), and waiting plot changes live in one `plotWork` queue. |

## Round, distant horizon (October 2026)

The fog is measured by horizontal distance from the town center (`TownAtmosphere.js`), so the
horizon is round instead of square. It starts at 170 units, leaving open prairie beyond the
farthest monument site (about 121), and reaches full fog at 320. The terrain, river and railway run
to `TOWN_EDGE` (±330 instead of ±130), and the main camera's far plane is 700 so the widest orbit
still reaches full fog.

| Change           | Where                                      | Cost                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Far terrain ring | `landscapeGeometry()` in `TownMillrace.js` | The core lattice stops at ±130. Beyond it a separate 20-unit lattice stays fine only across the river valley, the trail, the flight corridor and the railway cutting, and fans around the core's border vertices like the millrace patch. The ground mesh is 47,968 triangles (42,990 at ±130); running the core's rows and columns out to ±330 would cost about 55k. |
| Welded railway   | `addRailroad()` in `TownEraActivity.js`    | One-unit rails and ballast only within `RAIL_JOINTED` (±60: the bridge grade and the opening's build wave); one welded length per side beyond it, with a sleeper per unit throughout. The railway is 22,428 triangles (34,932 at ±140, 80,748 if jointed out to ±330).                                                                                                |
| River fog        | `buildRiver()` in `TownRiver.js`           | The live river blends its fog in linear light before tone mapping, like the cached prairie, so its far end fades into the same horizon color instead of showing a pale tip.                                                                                                                                                                                           |

Tests: `testing/town-render-hotspots.test.js` (terrain and railway triangle budgets, crack-free
terrain), `testing/town-camera.test.js` (round fog, clearance, open river and cutting on the far
terrain) and `testing/river-transport.test.js` (welded lengths only on level line).

## Proposed next steps (not implemented)

- **B1 (rest).** Stop the ground casting shadows. Kept for now because the mine hillside inside the
  shadow camera can shade the mine works.
- **B2.** Render event and VIP insets offscreen at about 20–30 Hz instead of re-rendering the whole
  town every frame.
- **B3.** Put the 28–54 per-building sign textures in one atlas.
- **C1.** An incremental path for layout-changing completions (scenery refresh with new plots);
  keep the full rebuild for era changes only. Same-layout multi-plot changes are covered by C0.
- **C2.** An interaction quality mode (lower pixel ratio and cache MSAA during drags and reveals).
- **C3.** Cheaper character instancing updates (per-root visibility instead of per-mesh ancestor
  walks).

## October 22 visual follow-up: animal detour slices

A matched headless complete Riverlight fixture showed comparable total animal
preparation work at `823e9713` and `ab7a9f24`, but one late-era mesh detour searched
991 nodes in a single step (about 41 ms in that diagnostic, versus a baseline
maximum of about 14 ms). These are Node diagnostic timings, not browser frames.

`animalNavigation()` checks an 8 ms work budget inside its detour search,
including rejected candidates and the final closing leg. Cheap searches finish
without count-based pauses. The clock resets immediately after resuming, so
time awaiting idle work never consumes the next slice. This bounds the formerly
indivisible detour and matches the existing 8 ms deferred-animal job budget
(`scheduleWork` defaults to 4 ms, but `TownAnimals` already requests 8 ms).
Neither scheduler budget nor API changes. Search order, collision predicates,
search limits and synchronous `plan()` / `route()` results stay the same.
Cancellation still follows the existing generation-owned
scheduler. Tests in `testing/town-animal-detour-slices.test.js` cover bounded
collision work, cancellation, interleaved searches, closing routes and real mesh
clearance. Reverting this change restores the single synchronous detour call.

An initial 32-candidate checkpoint preserved the exact work and routes but added
165 detour resumptions. In eight matched browser pairs its paused animal drain
rose from 4,007 to 4,650 ms (mean +643 ms, paired 95% interval +368 to +937 ms).
That candidate was not landed. The elapsed-time checkpoint lets cheap searches
finish together; its own paired drain and step histogram remain required gates.

A separately measured six-second post-resident browser window showed different
VIP inset activation between snapshots. Its frame intervals must be compared
with matched inset state; that observation does not establish an animal-work
regression. No inset rendering or event probability is changed by this patch.

## October 23: background save transport and town offer work

The initial `profile-return.mjs` / `attribute.mjs` capture at 4× CPU slowdown
showed a 699 ms return task dominated by `upgradeOffer → modernization → benefit`,
plus plot swaps and route preparation. This was a guest town with no server sync:
the report's suspected cause was only part of the problem. A separate mocked
account with a synthetic 1,500-receipt offline history (2,897,543 JSON bytes)
exposed repeated save parsing/stringification and synchronous IndexedDB cloning.
Sync performs no client SHA/compression stage; receipt validation is already constant-time.

`backgroundJson.worker.js` now owns JSON processing, HTTP response delivery and
recovery/upload IndexedDB transactions. Receipt transfers use eight-action messages
and rendering yields; immutable journals can reuse two bounded worker references.
The same durable database, outbox UUIDs, receipt acknowledgements and server API
remain in use. Worker absence uses the existing synchronous APIs. An in-flight
worker network failure has an unknown server outcome and is **not** replayed by
the fallback; the existing outbox/retry handling owns that outcome.

Sync starts and commits wait past boot/mine-transition rendering and an idle
opportunity. Worker-generated town writes compare the exact durable record and
account generation after yielding, retrying against intervening gameplay. Status
consumers read metadata cached by local writes and invalidated by browser storage
events, rather than copying the full localStorage string repeatedly. Failed writes
do not publish new cached metadata. Identical remote gameplay only adopts its
receipt state; changed profiles preserve equal store fields and the existing town
scene. Income checkpoints remain part of remote-application comparisons.

The contained non-sync fix computes a modernization's supply delta for the one
changed provider instead of traversing the entire town twice per offer. Its finish
override also avoids spreading the guarded town and building maps for each offer. Exhaustive
era/building/tier comparisons and a newly registered provider regression preserve
the previous supply/benefit results. Gameplay, rewards and unlimited moves are unchanged.

Three captures per scenario used the same 4× CPU slowdown. The large-backlog
figures below include tasks dominated by sync transport, snapshot storage **and**
its atomic localStorage commit. Figures are medians in milliseconds; maximum task
means the largest attributed task in each run, not the largest frame in the game.

| Large-backlog scenario                               | Before: max / TBT | After: max / TBT |
| ---------------------------------------------------- | ----------------: | ---------------: |
| Launch                                               |       595 / 2,644 |           44 / 0 |
| Mine return                                          |       819 / 3,175 |         124 / 74 |
| Village sync (rendering paused to isolate save work) |       746 / 2,938 |          94 / 77 |

The remaining >50 ms sync tasks are atomic localStorage commits. Launch/return
figures precede the final removal of a redundant full-record CAS read; the village
figure is repeated on the final code. The final comparison after all yields still
protects every commit; a stale no-op is retried too. Worker-owned serialization/network/IndexedDB work no longer
dominates >50 ms tasks in these captures. Launch/return captures are fixed windows;
large uploads can still be in progress when those windows end. The idle capture
also covers upload processing, rather than only delaying it beyond startup.

A normal live motor-age village (8,868-byte fixture, three captures at 4×) showed
that sync was not the leading cause. Ranked by pre-change blocking time:

| Cause                         | Before: max / TBT | After: max / TBT | Evidence / decision                                                                             |
| ----------------------------- | ----------------: | ---------------: | ----------------------------------------------------------------------------------------------- |
| Browser/native/unsampled      |         403 / 513 |          83 / 33 | Native/resource trace events; no invented JS attribution.                                       |
| Town offer/supply queries     |         503 / 453 |          69 / 19 | `upgradeOffer → modernization → benefit`; reduced provider work and removed guarded-map copies. |
| Plots/navigation              |         158 / 453 |        119 / 179 | `TownPlots`, routes/spatial queries; no renderer changes in this patch.                         |
| Rendering                     |         179 / 418 |        281 / 531 | `TownDiorama`/frame-cache/Three render stacks; remains unresolved.                              |
| Deferred animals/presentation |          129 / 79 |           18 / 0 | Deferred habitat/route preparation; timing varies with initialization, no fix claimed here.     |
| Sync                          |            15 / 0 |           11 / 0 | Small normal profiles had no attributed >50 ms sync task in either version.                     |

The boot rebuild is also substantial: median largest layout/navigation task was
5,727 ms before and 9,693 ms after in the large-backlog launch captures. This code
was unchanged; software WebGL, asset initialization and heavy concurrent checks
make those totals unsuitable for a causal performance claim. Initial captures
ran during severe memory contention and Docker interruptions; they are retained
as diagnostics, not presented as clean benchmark results. The report therefore
claims removal of identified sync work and repeated offer work, **not** that all
village freezes are fixed. Raw per-task attribution and repeated-run distributions
are retained with the profiles.

Captures and JSON attribution are in `/tmp/moon-shots/sync/`. Reproduce with
`testing/browser/sync-profile.mjs` and `sync-profile-attribution.mjs` after generating
era fixtures in Docker, following the media-tooling setup. The harness accepts
`label launch|return|idle repetition receiptCount`; `LIVE=1` keeps the village
rendering during idle captures, and `SHOTS=0` skips redundant screenshots.
Attribution records every >50 ms main-thread task inside the CPU-profile window;
unsampled/native work stays explicit. TBT is `sum(max(0, duration − 50 ms))`.

Local gameplay commits and the initial synchronous local save load remain durable
synchronous operations. The browser's atomic localStorage write also stays on the
main thread, so this is **not a claim of fully non-blocking sync for arbitrarily
large saves**. Moving that authority to IndexedDB needs a separate migration and
cross-tab design: initialize/read there before mounting, keep gameplay commits
durable, and preserve outbox/recovery ownership across tab handoffs and crashes. Plot swaps, route/habitat generation and first WebGL rendering
remain candidates for further slicing/material preparation. These captures use
software WebGL and do not establish a hardware shader/texture-upload diagnosis;
label projection and audio decoding were not independently established as leading
causes. Physical Capacitor devices still need a device-level profiling pass.

## October 25: construction frame check and sliced route planning (issue #54)

### Construction frame check

`testing/browser/town-construction-frames.cjs` measures how long the main thread stalls while a
construction starts or finishes and the player keeps orbiting the camera. It mounts the valley's
`TownDiorama` in a fixture page, builds an Industrial-era town from the era-demo progression
(every earlier era finished), focuses the camera on the building, holds a real mouse drag that
orbits the camera, and applies the change the way `TownScene.update()` does: hammer cue, a painted
frame, then `changeTown(..., constructionId, { keepCamera: true })`. The window runs until the
reveal has settled (its shadow render), plot work is done and life is ready, plus 2.5 seconds.

| Scenario          | Building    | Path                                                                               |
| ----------------- | ----------- | ---------------------------------------------------------------------------------- |
| `start`           | Rail Depot  | Buying the modernization raises its scaffolding: one-plot swap with a reveal.      |
| `finish-swap`     | Rail Depot  | Finishing it leaves the layout alone: one-plot swap with a reveal.                 |
| `finish-topology` | Power House | Finishing it changes plots, tracks and electricity: prepared update, full rebuild. |

Each run reports frame intervals (worst, over 50 and 100 ms, jank beyond 16.7 ms), browser long
tasks with the town phases that overlapped them, the worst pointer input delay and the
`townTimings()` stages, then medians over the runs. It is a measurement, not a pass/fail test.

The setup is Chromium with software WebGL (SwiftShader), a 4× CPU slowdown on the page's main
thread, a 412×732 viewport at pixel ratio 1 and the render tier pinned to `low` (adaptive quality
is off so runs stay comparable). The GPU work runs unthrottled on the CPU, so frame rates are not
a phone's. Read the numbers as relative between two builds measured under the same load; they are
not physical-device evidence.

Run it against the Docker dev server as for the
[board motion check](deep-mine-levels.md#board-motion-check), sharing the server's network so
other containers starting cannot drop requests:

```bash
docker run -d --rm --name hollow-frames-web --user "$(id -u):$(id -g)" -e HOME=/tmp -p 127.0.0.1:8192:8192 -v "$PWD":/app -w /app node:24-bookworm-slim npm run dev -- --host 0.0.0.0 --port 8192 --strictPort
docker run --rm --network container:hollow-frames-web --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/app -w /app -e PH_TOWN_OUTPUT=/app/output/town-frames.json mcr.microsoft.com/playwright:v1.55.0-noble sh -c 'npm i --no-save --silent --prefix /tmp/pw playwright@1.55.0 && PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright node testing/browser/town-construction-frames.cjs'
docker stop hollow-frames-web
```

Options: `PH_TOWN_RUNS` (3), `PH_TOWN_SCENARIOS`, `PH_TOWN_ERA` (`industrial`), `PH_TOWN_BUILDING`
(a building id instead of the automatic pick), `PH_TOWN_THROTTLE` (4), `PH_TOWN_TIER` (`low`),
`PH_TOWN_OUTPUT` (JSON report), `PH_TOWN_PROFILE_DIR` (a `.cpuprofile` per run) and
`PH_TOWN_LIST=1` (list the open era's constructions and the layout parts each finish changes).

To compare two builds fairly on a shared machine, serve each from its own dev server (for example
a `git archive` of the base commit with its own `node_modules`) and alternate one run of each.

### Changes

New timings: `activate-*` stages inside `tryActivatePlot()`, `update-*` stages inside
`rebuildTown()`, `slow-tick` and `slow-render` for frames over 50 ms, and `<name>-step` entries for
any scheduled step over 50 ms (`route-repair`, `life`, `animals`, `prepare-scenery`), so
`townTimings().longTasks` names what blocked input. Scheduled work's aggregate entries no longer
claim long tasks they only spanned.

| Commit     | Change                                 | Where                                                                                                   | Effect / revert note                                                                                                                                                                                                                        |
| ---------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `809d0ef1` | Resumable itinerary legs               | `TownItineraries.legSteps()`, `directLegSteps()`, `planWalk()`                                          | Route repair and life population yield inside each street leg's detour searches. A leg paused while footprints changed is planned again. `leg()` and `directLeg()` keep their results. Revert: call `this.leg()` in `plans()` and `beat()`. |
| `2c81cec9` | Early-exit edge test                   | `detourSteps()` `search` in `TownNavigation.js`                                                         | `!this.segment()` replaces collecting every nearby footprint with `nearbySegment().some(...)`; same answer.                                                                                                                                 |
| `e83ba67e` | Clearance kept away from a change      | `TownNavigation.replaceOwner()`, `renewCertificates()`, `track()`                                       | Prepared paths whose own points miss the changed footprints keep their certificate, so walkers re-check only nearby routes. Certificates carry their own points' bounds. Revert: drop the `renewCertificates()` call.                       |
| `f4ef6d1e` | Bounds pre-check in `clear()`          | `TownNavigation.clear()`                                                                                | Footprints whose bounds lie farther than the margin are skipped before the exact polygon distance. A seeded test compares it with measuring every footprint.                                                                                |
| `2c9e5e20` | One copy per batched geometry          | `placedCopy()` in `TownGeometries.js`; `TownPrimitives.batchWork()`, `TownStatics.prepare()`            | Copies each array once instead of `clone()`'s two copies and bounds recomputation; merged buffers equal `clone().applyMatrix4()`. Revert: use `geometry.clone().applyMatrix4(matrix)` again.                                                |
| `f9fda3b3` | Layout scenery built ahead             | `TownScenery.definitions()`, `prepare()`, `update(view, town, prepared)`; rebuild job in `changeTown()` | Roads, power and lamps of a layout-changing completion are built off screen, one root per idle slice, while the hammer cue shows; the rebuild adopts them. Instant changes and frameless environments prepare at once.                      |
| `74b55fd9` | Kept plots' service drops probed ahead | `serviceDropsWork()` in `TownEvolution.js`; `prepareRebuild()`, `refreshServiceDrops(…, prepared)`      | Drops of plots the rebuild keeps are probed against the grid it will show. The rebuild keeps those whose plot group and grid match and probes the rest, including the revealed building's own drop, as before.                              |

Tests: `testing/town-itineraries.test.js`, `testing/town-navigation.test.js`,
`testing/town-statics.test.js`, `testing/town-render-hotspots.test.js` and
`testing/town-construction-stutter.test.js`.

### Measurements

Four alternating pairs on October 25: one baseline run (`dc99e615`, the timings without the fixes)
then one run of `74b55fd9`, each covering all three scenarios. One-minute load average at each
trigger: 3.2–9.0 for the baseline and 5.1–8.3 after; most of it is the check's own Chromium and dev
server. Medians of four runs:

| Scenario          | Metric                       | Before        | After       |
| ----------------- | ---------------------------- | ------------- | ----------- |
| `start`           | Worst frame                  | 1,333 ms      | 233 ms      |
|                   | Long tasks (worst)           | 12 (1,384 ms) | 3 (225 ms)  |
|                   | Blocking time (Σ over 50 ms) | 1,851 ms      | 206 ms      |
|                   | Worst input delay            | 1,440 ms      | 172 ms      |
|                   | Frames over 50 / 100 ms      | 64 / 20       | 57 / 16     |
| `finish-swap`     | Worst frame                  | 1,267 ms      | 383 ms      |
|                   | Long tasks (worst)           | 8 (1,245 ms)  | 2 (208 ms)  |
|                   | Blocking time                | 1,668 ms      | 172 ms      |
|                   | Worst input delay            | 1,240 ms      | 350 ms      |
|                   | Frames over 50 / 100 ms      | 42 / 12       | 57 / 9      |
| `finish-topology` | Worst frame                  | 2,583 ms      | 467 ms      |
|                   | Long tasks (worst)           | 33 (2,579 ms) | 22 (457 ms) |
|                   | Blocking time                | 12,102 ms     | 1,425 ms    |
|                   | Worst input delay            | 1,224 ms      | 513 ms      |
|                   | Frames over 50 / 100 ms      | 67 / 29       | 745 / 134   |
|                   | Window until life is ready   | 25 s          | 84 s        |

Per stage (median of each run's longest call, 4× slowdown):

| Stage                                    | Before               | After                                        |
| ---------------------------------------- | -------------------- | -------------------------------------------- |
| Longest route-repair step (start / swap) | 1,384 / 1,246 ms     | 76 / 56 ms                                   |
| Longest life step (layout change)        | 2,576 ms             | 399 ms                                       |
| Life population CPU (layout change)      | 13.1 s               | 6.9 s                                        |
| Full rebuild (`full-update`)             | 1,150 ms             | 430 ms                                       |
| … roads and wires (`update-scenery`)     | 561 ms               | 3 ms (prepared in 35 slices, longest 218 ms) |
| … service drops                          | 237 ms               | 5 ms                                         |
| … navigation / statics / plots / render  | 70 / 66 / 44 / 42 ms | 111 / 94 / 76 / 79 ms                        |
| Settlement statics, longest step (start) | 16 ms                | 23 ms                                        |

The frame rate averaged over each window is about the same before and after (13–16 frames per
second in this software-rendered setup). Before, it alternated between 33 ms frames and stalls of
one to three seconds; after, frames run at a steadier 67–83 ms while the sliced work proceeds. The
layout change's window is longer because its life population (now about 7 s of CPU at 4×) runs in
8 ms idle slices: with the main thread this busy, they mostly run on the 100 ms idle-callback
timeout, so villagers take about a minute to finish planning their outings instead of about 20
seconds. That also counts more frames over 50 ms. Single-pair runs between the fixes showed most of
the swap gains after the itinerary and navigation fixes alone (blocking 1.9–2.1 s down to about
0.25 s); preparing the scenery and drops then took the layout change's worst task from about 1.8 s
to about 0.5 s.

Remaining hotspots in these measurements:

- The full rebuild is still one task of about 430 ms at 4× (navigation, static batching, plots,
  render), and the prepared road root is one slice of about 220 ms.
- A layout change re-plans every villager's outings on a new navigation index: about 7 s of CPU at
  4×. Keeping the legs and detours the change cannot affect across the rebuild would cut it.
- Life steps of up to 400 ms remain where `addPerson()` and VIP arrivals plan walks synchronously
  (`prepareActorWalk()`).
- A swap's activation (about 100–150 ms) and its first render are unchanged.

These are headless numbers. Physical phones still need a pass with `prospectDebug.townTimings()`
and `townFrameStats()`.

## Frame and download budgets, November 2026

`testing/browser/frame-budget.cjs` holds the game's own script time per frame on a dev build with a
375×690 viewport and a 4× CPU slowdown. The first-download figure comes from the production build.
SwiftShader draws on the CPU, so these guard against regressions and don't predict a phone.

| Scene                              | Script per frame | Ceiling | Frame interval p50 / p95 |
| ---------------------------------- | ---------------- | ------- | ------------------------ |
| Level 13                           | 3.1–3.9 ms       | 12 ms   | 16.7 / 33.4 ms           |
| Level 60                           | 5.1 ms           | 12 ms   | 16.7 / 33.4 ms           |
| Level 376                          | 5.8–7.0 ms       | 12 ms   | 16.7 / 33.4–50 ms        |
| Level 397                          | 4.4–5.5 ms       | 12 ms   | 16.7 / 33.4 ms           |
| Twin Hollows town, camera orbiting | 24.7 ms          | 35 ms   | 50.1 / 149.9 ms          |

First download: 443 kB gzipped against a 480 kB ceiling. The town at this slowdown exceeds a 60 fps
frame on script alone, which matches earlier entries in this log; its ceiling stops it getting worse.

## First download, 11 November 2026

The era art pass (villager outfits, roof tones, the era cinematic's camera) took the first download
from 473.8 kB to 478.4 kB gzipped, 1.6 kB under its ceiling. Two changes followed.

| Change                               | Where                                                                                            | Effect / revert note                                                                                                                                                                                                                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Board renderer loads with the board  | `src/game/phaser/boardPresenters.js`, `attachRenderer()` in `src/stores/game/rendererBinding.js` | The game store imported `BoardAnimator` and `BoardInput`, so the board's animation, effects and sprite frames (about 100 kB of source) downloaded before the first screen. `BoardCanvas.vue` now hands them over with its renderer. `testing/board-chunk.test.js` holds the boundary. |
| Ceiling raised from 480 kB to 500 kB | `FIRST_DOWNLOAD_BUDGET` in `scripts/check-bundle-budget.mjs`                                     | Requested by the owner to leave room for era art. Revert: set it back to `480_000`.                                                                                                                                                                                                   |

First download after both changes and the newcomer animals and home variants: 458.4 kB gzipped
against the 500 kB ceiling. The frame budget was not re-measured cleanly on the development machine
(see the session notes in the commit); run `testing/browser/frame-budget.cjs` on a quiet machine
before a release.

## Board feel pass, 11 November 2026

`src/game/phaser/BoardJuice.js` adds decoration to ordinary moves: a lift and duck on a swap, a
squash as a gem lands, a rippled pop with a flash for a match, a rising score, and a small camera
shake from the third cascade tier. Its tweens run beside the move and are never awaited; a match
gains at most 48 ms (`CLEAR_RIPPLE`) and the opening cascade about 130 ms. Reduced motion turns
all of it off. Revert: remove the `this.juice` calls in `BoardAnimator.js`.

Mine script time per frame after the pass, same harness as the table above (4× slowdown, measured
on a busy development machine): level 13 4.7 ms, level 376 8.7 ms, level 397 5.5 ms, against the
12 ms ceiling. `testing/browser/board-motion.cjs` reports no stutter or stacked gems on levels 13,
373, 376, 385 and 397.

## Release 1.3.0 frame check, 17 November 2026

`testing/browser/frame-budget.cjs` (375 × 690, 4x CPU slowdown, script ms per frame), alternating
builds on the same dev server setup. The WSL development machine sat at a load average of 7–9 with
nothing busy in it, so every figure reads high; compare within a row, not with older entries.

| Build                                                                            | Levels 13 / 376 / 397       | Twin Hollows town |
| -------------------------------------------------------------------------------- | --------------------------- | ----------------- |
| `b7d8fb82` (this log's 24.7 ms baseline)                                         | 3.3–4.4 / 7.0–7.8 / 4.8–6.5 | 41.2, 41.0        |
| `7f9685e1` (preprod before the 1.3.0 additions)                                  | 4.8–6.1 / 7.0–8.1 / 5.8–5.9 | 46.2, 42.5, 71.1  |
| `d6f8e137` (with the third commission, Hollowborn Square, the tram and children) | 5.0–7.4 / 7.8–8.8 / 5.5–7.6 | 49.3, 45.8, 48.1  |

The baseline build that measured 24.7 ms on 2 November reads 41 ms here, so this machine reads
about 1.65 times high. Scaled by that, the town is about 27–28 ms with the 1.3.0 additions,
under its 35 ms ceiling, and within noise of the build before them; the boards stay under 12 ms.
The town scene is the valley, so the Moon's tram and children are not in it: measured on their
own (alternating, unthrottled), the Moon's per-frame work rose from about 115 to 160 µs. The
check still needs a run on a quiet machine to replace these scaled figures. Raw output is in
`output/next-release/frames/` (git-ignored).

## French first download, 21 November 2026

A French browser awaits the French text chunk before mounting (`src/i18n/index.js`), so its
first screen needs the page, everything it links and `fr-*.js`. The first-download check only
counted the links. `scripts/check-bundle-budget.mjs` now also measures the French path against
its own ceiling, and fails when the build has no single French chunk to measure.

| Path    | Gzipped at `ea03cc38` | Ceiling |
| ------- | --------------------- | ------- |
| English | 461,825 bytes         | 500,000 |
| French  | 609,510 bytes         | 615,000 |

The French text grew from 116 kB to 145 kB gzipped between `main` and 1.3.0. The ceiling holds it
where it is; splitting the startup strings from the rest of the dictionary is the way to bring it
down later.

## Council fixes frame check, 21 November 2026

`testing/browser/frame-budget.cjs` on `5d08eb5d` (the council's fixes), alternating with
`ea03cc38` (before them) on two dev servers at once, Twin Hollows town, 4x slowdown. The machine
sat at a load average of 8–25 from other sessions, so every figure reads far above the 17 November
ones and the ceilings fail on both builds; compare within the table only.

| Build      | Town script ms per frame, rounds 1 / 2 / 3 |
| ---------- | ------------------------------------------ |
| `ea03cc38` | 282.4 / 120.6 / 432.1                      |
| `5d08eb5d` | 281.7 / 321.8 / 311.2                      |

The two builds overlap round by round, so the fixes add no measurable town cost. Boards 13, 376,
397 and 583 read 12–19 ms in the same session against the 12 ms ceiling, about the 2–3 times the
load explains. The release still needs this check on a quiet machine. Raw output stays in the
session scratchpad, not the repository.

## Construction stutter, second pass, 25 December 2026 (issue #54)

`testing/browser/town-construction-frames.cjs` can now also report the main thread's processor time
(`PH_TOWN_CPU=1`). On a shared machine a frame or long task also counts the time other programs
took; processor time counts only what the page's main thread did (game, browser and the measuring itself),
so it compares two builds better.

What changed:

- Models already drawn by a batch leave the per-frame matrix walk.
- A street leg is checked against the cells it crosses, not the whole town, and a layout change
  keeps the detours it cannot reach.
- The road and wire batches of a layout change are merged ahead of its rebuild.
- A plot kept through a change is measured once.
- Villagers, visitors, animals and bird arcs come in one step at a time.

Industrial town, 412 × 732, 4x slowdown, software WebGL, one fresh page per run, alternating builds,
in milliseconds. "After" is `f634e996`, before the review fixes; see the pull request for a repeat on
the final code. "Blocking" is the processor time of main-thread tasks beyond their first 50 ms.

| Scenario                                  | Before                      | After                       |
| ----------------------------------------- | --------------------------- | --------------------------- |
| New building opens (layout), blocking     | 2025 / 1669 / 1962 / 2960   | 1336 / 1254 / 1445 / 1985   |
| New building opens (layout), longest task | 496 / 446 / 459 / 618       | 382 / 312 / 391 / 464       |
| Building replaced in place, blocking      | 255 / 510 / 354 / 326 / 451 | 894 / 469 / 447 / 193 / 342 |
| Building replaced in place, longest task  | 181 / 305 / 184 / 259 / 245 | 663 / 299 / 278 / 159 / 218 |
| Construction starts, blocking             | 532 / 526 / 693             | 611 / 312 / 488             |

- Opening a building that changes the layout has 25 to 34% less blocking time in every pair.
- Replacing a building and starting construction show no clear difference. One replacement run had a
  single 663 ms task outside every measured stage; four more pairs did not repeat it.
- Frame times and total long-task time swing too much between runs on this machine (load average
  9 to 27) to show a gain. No phone was measured: see "On-device checks for preprod".
- One layout pair is left out, because another project's browser ran at the same time. It showed the
  same gain: blocking 3534 to 2459, longest task 808 to 438.
- Total processor time does not show a clear change. It was kept for three of the four layout pairs:
  59.1 / 55.8 / 40.2 s before, 45.0 / 50.8 / 47.7 s after. The gain is shorter tasks, not less work.

## French text for the settlements loads after the first screen, 26 December 2026

Chapters 102–115 took the French text chunk to 513,649 bytes and the French first download to
632,541 bytes gzipped, both over their ceilings. Text that only a settlement shows (the town and
Moon views, monuments, town events, commissions and letters) moved to `src/i18n/town.fr.json`.
It downloads with the failure messages once the first screen shows, and `loadTown()` waits up to
three seconds for it, so the town does not open in English. The ceilings stay where they were.

New text that only a settlement shows belongs in that file; ESLint accepts either one, and
`testing/i18n.test.js` keeps each text in a single catalog.

## Moon residents share their draws, 26 December 2026

The valley draws matching parts of all its villagers together (`TownActors`). The Moon did not: a
settler took about 13 draws and a Willowkin about 40, once in view and once in the shadow pass. The
two newest eras bring a full settlement to some forty residents. `MoonScene.populate` now hands its
settlers, rovers and tram to `TownActors`, with `castShadow` so their shadows stay.

Draw calls on the settled overview, every Moon building at level 3 (Docker Chromium):

| View     | Before the two eras | With them | Shared draws |
| -------- | ------------------: | --------: | -----------: |
| 1280×720 |                 602 |       887 |          133 |
| 390×844  |                 602 |       795 |          114 |

Residents outside the view are now drawn too, so that their shadows do not pop at the edges: a
close-up went from 218k to 250k triangles and from 354 to 79 draws. Screenshots before and after
match. Glass helmets keep their own draws (`sortGlass`), because a batch is sorted as one and
overlapping helmets would blend in the wrong order. Settlers with a stretched build get slightly
different light on a bent limb (up to 9° off): instancing does not support shear. No phone was measured. To revert, remove `this.residents` from `MoonScene.js`.
