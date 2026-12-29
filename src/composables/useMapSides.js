import { onBeforeUnmount, onMounted, shallowRef } from 'vue';
import { afterPaint } from '../game/PresentationWork';
import { mapSides } from '../game/town/TownMapHud';

// Browsers report a turn on the window, on the screen's orientation, or on both.
const turns = () =>
  [
    [globalThis.window, 'orientationchange'],
    [globalThis.window?.screen?.orientation, 'change'],
  ].filter(([target]) => target);

/** How far from each side of `element` a map's chrome stands, kept up to date. */
export function useMapSides(element) {
  const sides = shallowRef({});
  let observer, cancel;
  const measure = () => {
    if (!element.value) return;
    const next = mapSides(element.value);
    if (next.left !== sides.value.left || next.right !== sides.value.right) sides.value = next;
  };
  // Half a turn moves the notch to the other side without changing any size.
  const turned = () => {
    cancel?.();
    cancel = afterPaint(measure);
  };
  onMounted(() => {
    measure();
    observer = new ResizeObserver(measure);
    observer.observe(element.value);
    for (const [target, type] of turns()) target.addEventListener?.(type, turned);
  });
  onBeforeUnmount(() => {
    cancel?.();
    observer?.disconnect();
    for (const [target, type] of turns()) target.removeEventListener?.(type, turned);
  });
  return sides;
}
