import { expect, it, vi } from 'vitest';
import { TownDiorama } from '../src/game/town/TownDiorama';
import { MoonScene } from '../src/game/town/moon/MoonScene';

// A rebuilt map shares the page with the scene it replaces: whatever that one could not
// free, it must no longer answer taps, draw frames or hold the camera.
it.each([
  ['the valley', TownDiorama],
  ['the Moon', MoonScene],
])('ends all that %s still does, even when freeing it fails', (_, Map3D) => {
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const listening = () => ({ removeEventListener: vi.fn(), dispose: vi.fn() });
  const onSelect = vi.fn(),
    surface = new EventTarget();
  const scene = Object.assign(Object.create(Map3D.prototype), {
    generation: 0,
    canvas: { style: {} },
    onSelect,
    renderer: { setAnimationLoop: vi.fn() },
    observer: { disconnect: vi.fn() },
    controls: listening(),
    unwatchContext: vi.fn(),
    presentation: {
      dispose() {
        throw new Error('No context');
      },
    },
  });
  // Only the Moon's scene listens for taps itself; the valley's belong to its component.
  if (Map3D === MoonScene) scene.attachInput(surface);
  expect(() => scene.dispose()).toThrow('No context');
  expect(scene.renderer.setAnimationLoop).toHaveBeenCalledExactlyOnceWith(null);
  expect(scene.observer.disconnect).toHaveBeenCalledOnce();
  expect(scene.controls.dispose).toHaveBeenCalledOnce();
  expect(scene.unwatchContext).toHaveBeenCalledOnce();
  if (Map3D !== MoonScene) return vi.unstubAllGlobals();
  surface.closest = () => ({ dataset: { moonLot: 'moonstoneWorkshop' } });
  for (const type of ['pointerdown', 'pointerup'])
    surface.dispatchEvent(
      Object.assign(new Event(type), { button: 0, pointerId: 1, clientX: 0, clientY: 0 }),
    );
  expect(onSelect).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
