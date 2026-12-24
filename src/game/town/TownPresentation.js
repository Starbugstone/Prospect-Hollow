import { beginEventCamera, restoreEventCamera } from './TownEventCamera';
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
// Shared camera ownership and cleanup. Content adapters own only temporary visuals.
export class TownPresentation {
  constructor(d, definition) {
    this.d = d;
    this.definition = definition;
    const ownCamera = !d.eventCamera || !!d.eventCamera.returning;
    if (ownCamera) beginEventCamera(d);
    try {
      this.effect = new renderers[definition.id](d, definition);
    } catch (error) {
      // Nobody is left to dispose of this presentation and return the camera.
      if (ownCamera) restoreEventCamera(d);
      throw error;
    }
  }
  static supports(id) {
    return Object.hasOwn(renderers, id);
  }
  frame(time, still = false) {
    const d = this.d;
    const { eye, focus, shadowPhase } = this.effect.frame(time, still);
    if (!still) {
      const t = Math.min(1, time / 1.4);
      d.camera.position.lerpVectors(d.eventCamera.position, eye, t * t * (3 - 2 * t));
      d.controls.target.lerpVectors(d.eventCamera.target, focus, t * t * (3 - 2 * t));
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
  dispose(restore = true) {
    this.effect.dispose();
    if (restore) restoreEventCamera(this.d);
    this.d.renderer.shadowMap.needsUpdate = true;
    if (this.d.frameCache) this.d.frameCache.valid = false;
  }
}
