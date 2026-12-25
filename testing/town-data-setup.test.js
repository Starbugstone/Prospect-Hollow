import { expect, it } from 'vitest';
import { Group } from 'three';
import { ERAS } from '../src/data/eras';
import { footprintLoaders } from '../src/data/generated/footprintLoaders';
import { footprintsFor } from '../src/game/town/FootprintCatalog';
import { ALL_MESH_FAMILIES, available } from '../src/game/town/assets/MeshCatalog';

// Without this data, towns in tests quietly fall back to procedural models.
it('has every mesh family and era footprint ready when a test file imports them', async () => {
  expect(ALL_MESH_FAMILIES.length).toBeGreaterThan(0);
  for (const family of ALL_MESH_FAMILIES) expect(available(family), family).toBe(true);
  expect(Object.keys(footprintLoaders).sort()).toEqual(ERAS.map((era) => era.id).sort());
  for (const [era, load] of Object.entries(footprintLoaders)) {
    const [key] = Object.keys((await load()).keys);
    expect(footprintsFor(key, new Group()).provisional, era).toBe(false);
  }
});
