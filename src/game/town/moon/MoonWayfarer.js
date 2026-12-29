import * as THREE from 'three';
import { moonLotPose } from '../../../data/moonSettlement';
import { wayfarerPlace } from '../../../data/starward';
import { wayfarer } from '../buildings/moonPassage';
import { NURSERY_BERTH } from '../buildings/moonSpring';
import { glowTexture } from './MoonFlora';

// The Wayfarer once it has left its cradle: a point of light in orbit, and the ship itself
// at its mooring over the dock while it is home. Its journeys are the milestone scenes'
// (MoonMilestones.js); both read the same mooring and heading.
const TAU = Math.PI * 2;
// One orbit, in seconds, of which the light crosses the sky for a little over half.
const ORBIT = 260;
const MOORING_HEIGHT = 9;

/** The nursery's place on its dock, in the world. */
export function nurseryBerth(out = new THREE.Vector3()) {
  const { x, z, rotation } = moonLotPose('receivingDock');
  return out.set(
    x + NURSERY_BERTH.z * Math.sin(rotation),
    NURSERY_BERTH.y,
    z + NURSERY_BERTH.z * Math.cos(rotation),
  );
}
/** Where the ship rides at its mooring, right over the garden it brought. */
export const wayfarerMooring = () => nurseryBerth().setY(MOORING_HEIGHT);
export const MOORED_HEADING = 0.5;

/** A soft additive light that faces the camera and shines through the haze. */
export function glow(parent, color, size, opacity = 1) {
  const material = new THREE.SpriteMaterial({
    map: glowTexture(),
    color,
    opacity,
    fog: false,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  material.userData.transient = true;
  const sprite = new THREE.Sprite(material);
  sprite.scale.setScalar(size);
  sprite.name = 'Glow';
  parent.add(sprite);
  return sprite;
}
// A membrane of gold light, `reach` out from the hull and swept back, bellied like cloth.
function lightSail(reach = 5.4) {
  const [across, out] = [6, 8];
  const geometry = new THREE.PlaneGeometry(1, 1, across, out);
  const { position } = geometry.attributes;
  const colors = new Float32Array(position.count * 3),
    [root, tip, rib] = ['#c26f1d', '#fff0b8', '#ffffff'].map((c) => new THREE.Color(c)),
    color = new THREE.Color();
  for (let n = 0; n < position.count; n++) {
    const u = position.getX(n) + 0.5,
      v = position.getY(n) + 0.5;
    // Wide at the shoulder, narrowing to a swept tip.
    const chord = 2.5 + Math.sin(Math.min(1, v * 1.7) * Math.PI * 0.5) * 1.5 - v * v * 3.1;
    position.setXYZ(
      n,
      1.1 - v * v * 2.6 - (1 - u) * chord,
      v * reach,
      Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.55,
    );
    color.copy(root).lerp(tip, v * 0.75 + u * 0.25);
    if (!(n % (across + 1)) || n % (across + 1) === across) color.lerp(rib, 0.5);
    color.toArray(colors, n * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.userData.owned = true;
  return geometry;
}
/**
 * The ship, ready to fly: its great light-sails, its lamps, and turned by
 * heading, climb and bank. `setSails` opens them from furled (0) to full (1). */
export function wayfarerFlight(d, parent, open = 0) {
  const ship = wayfarer(d, parent, open);
  ship.rotation.order = 'YZX';
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });
  material.userData.transient = true;
  const geometry = lightSail();
  // Two raised over the hull and two spread to its sides, like a dragonfly's wings.
  const great = [-0.55, 0.55, -1.75, 1.75].map((lean) => {
    const sail = new THREE.Mesh(geometry, material);
    sail.name = 'Light sail';
    sail.rotation.x = lean;
    ship.add(sail);
    return sail;
  });
  const { setSails } = ship.userData;
  ship.userData.setSails = (amount) => {
    // The cloth sails stay half furled, so they never cut through the membranes of light.
    setSails(amount * 0.45);
    great.forEach((sail, n) => {
      // One after another, the raised pair first.
      const spread = Math.min(1, Math.max(0, amount * 1.6 - (n > 1 ? 0.6 : 0)));
      sail.visible = spread > 0.02;
      sail.scale.set(0.25 + 0.75 * spread, spread, spread);
    });
  };
  ship.userData.setSails(open);
  glow(ship, '#ffd68a', 2.6, 0.55).position.set(-3.1, 0, 0);
  glow(ship, '#a9f0ff', 1.8, 0.7).position.set(1.5, 0.55, 0);
  return ship;
}

export class MoonWayfarer {
  constructor(scene) {
    this.scene = scene;
    this.place = null;
    // A scene that flies the ship itself hides this one until it is over.
    this.staged = false;
  }
  update(town) {
    const place = wayfarerPlace(town);
    if (place === this.place) return;
    this.clear();
    this.place = place;
    if (place === 'cradle') return;
    this.root = this.scene.d.group(this.scene.scene);
    this.root.name = 'The Wayfarer afield';
    if (place === 'home') {
      this.ship = wayfarerFlight(this.scene.d, this.root);
      this.mooring = wayfarerMooring();
    } else this.light = glow(this.root, place === 'onward' ? '#a8ffb4' : '#ffe2a0', 5);
  }
  step(time, still = false) {
    if (!this.root) return;
    this.root.visible = !this.staged;
    if (this.staged) return;
    if (this.ship) {
      this.ship.position.copy(this.mooring);
      this.ship.rotation.set(0, MOORED_HEADING, 0);
      if (still) return;
      this.ship.position.y += Math.sin(time * 0.5) * 0.18;
      this.ship.rotation.x = Math.sin(time * 0.37) * 0.03;
      return;
    }
    // From the east, high over the Far Rim and down in the west. With reduced motion it
    // rests where the first view of the Moon shows it.
    const a = still ? TAU * 0.27 : ((time / ORBIT + 0.12) % 1) * TAU;
    const rise = Math.sin(a);
    this.light.visible = rise > -0.05;
    this.light.position.set(Math.cos(a) * 210, 6 + rise * 74, -190);
  }
  clear() {
    this.scene.d?.clearGroup(this.root);
    this.root = this.ship = this.light = null;
  }
  dispose() {
    this.clear();
  }
}
