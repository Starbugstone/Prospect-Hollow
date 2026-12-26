import { beginEventCamera } from './TownEventCamera';
import { clearCinematicTerrain } from './TownLandscape';
import { TownRailwayOpening } from './TownRailwayOpening';
import { TownMineEraConstruction } from './TownMineEraConstruction';
import { TownCompletionFireworks } from './TownCompletionFireworks';
import { TownMonumentUnveiling } from './TownMonumentUnveiling';

const renderers = {
  'railway-opening': TownRailwayOpening,
  'era-mine': TownMineEraConstruction,
  'three-star-celebration': TownCompletionFireworks,
  'monument-unveiling': TownMonumentUnveiling,
};
// Takes the camera for one presentation. Content adapters own only temporary visuals, and the
// map that shows the presentation returns the camera (`restoreEventCamera`). A map passes its
// own scenes in `own`, beside the shared ones.
export class TownPresentation {
  constructor(d, definition, own = {}) {
    this.d = d;
    this.definition = definition;
    beginEventCamera(d, definition);
    this.effect = new (own[definition.id] ?? renderers[definition.id])(d, definition);
  }
  static supports(id) {
    return Object.hasOwn(renderers, id);
  }
  frame(time, still = false) {
    const d = this.d;
    const { eye, focus, shadowPhase } = this.effect.frame(time, still);
    if (!still) {
      const t = Math.min(1, time / 1.4);
      d.camera.position.lerpVectors(d.eventCamera.fromPosition, eye, t * t * (3 - 2 * t));
      d.controls.target.lerpVectors(d.eventCamera.fromTarget, focus, t * t * (3 - 2 * t));
      // Each map's own ground: the valley's terrain unless the map supplies its height.
      clearCinematicTerrain(d.camera.position, d.controls.target, d.terrainHeight);
      d.camera.lookAt(d.controls.target);
    }
    // The valley advances its scenery here; a map without per-frame motions (the Moon) has none.
    for (const motion of d.motions ?? []) motion(d.elapsed);
    const phase = shadowPhase ?? (time < 7 ? 0 : 1);
    if (this.phase !== phase) d.renderer.shadowMap.needsUpdate = true;
    this.phase = phase;
    if (d.frameCache) d.frameCache.valid = false;
    d.render();
  }
  dispose() {
    this.effect.dispose();
    this.d.renderer.shadowMap.needsUpdate = true;
    if (this.d.frameCache) this.d.frameCache.valid = false;
  }
}
