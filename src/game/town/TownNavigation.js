import { BRIDGE, bridgeDeckHeight, streetHeight } from './TownRiver';
import { footprintDistance, sweptClear } from './BuildingFootprints';
import { Vector3 } from 'three';
import { prepareRoute, routePose } from './TownRoutes';
import { finishWork } from '../PresentationWork';
import { cellKey } from './TownMath';
import { VILLAGER_WALK_SPEED } from './TownGait';

// Physical footprint plus a visible gap. No mesh intersections or physics bodies.
import { NPC_BODY_MARGIN } from '../../data/townClearances';
export const NPC_MARGIN = NPC_BODY_MARGIN;
const CELL = 4,
  SIDES = 12,
  EPS = 1e-6,
  BOUNDS_SLACK = 1e-9;
// Kept plots hand the same footprint objects to every new index: measure each once.
const measuredBounds = new WeakMap();
function obstacleBounds(o) {
  let bounds = measuredBounds.get(o);
  if (!bounds) {
    bounds = measureBounds(o);
    // The circle around those bounds, to clear a slanted line their box still touches.
    bounds.x = (bounds.minX + bounds.maxX) / 2;
    bounds.z = (bounds.minZ + bounds.maxZ) / 2;
    bounds.reach = Math.hypot(bounds.maxX - bounds.x, bounds.maxZ - bounds.z);
    measuredBounds.set(o, bounds);
  }
  return bounds;
}
function measureBounds(o) {
  return o.polygon
    ? {
        minX: Math.min(...o.polygon.map((p) => p[0])),
        maxX: Math.max(...o.polygon.map((p) => p[0])),
        minZ: Math.min(...o.polygon.map((p) => p[1])),
        maxZ: Math.max(...o.polygon.map((p) => p[1])),
      }
    : { minX: o.x - o.radius, maxX: o.x + o.radius, minZ: o.z - o.radius, maxZ: o.z + o.radius };
}
function forCells(bounds, visit) {
  for (let x = Math.floor((bounds.minX - 2) / CELL); x <= Math.floor((bounds.maxX + 2) / CELL); x++)
    for (
      let z = Math.floor((bounds.minZ - 2) / CELL);
      z <= Math.floor((bounds.maxZ + 2) / CELL);
      z++
    )
      visit(cellKey(x, z));
}
const overlaps = (a, b) =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minZ <= b.maxZ && a.maxZ >= b.minZ;
function extend(area, minX, maxX, minZ, maxZ) {
  area.minX = Math.min(area.minX, minX);
  area.maxX = Math.max(area.maxX, maxX);
  area.minZ = Math.min(area.minZ, minZ);
  area.maxZ = Math.max(area.maxZ, maxZ);
}
const SHAPE_KEYS = ['x', 'z', 'y', 'radius', 'height'];
function sameShape(a, b) {
  if (SHAPE_KEYS.some((key) => a[key] !== b[key])) return false;
  if (!a.polygon || !b.polygon) return a.polygon === b.polygon;
  return (
    a.polygon.length === b.polygon.length &&
    a.polygon.every((p, i) => p[0] === b.polygon[i][0] && p[1] === b.polygon[i][1])
  );
}
export function walkObstacle(root, x, z, radius, height = 3) {
  (root.userData.walkObstacles ??= []).push({ x, z, radius, height });
}
// `previous` is the index this one replaces: what it already searched away from every
// changed footprint is kept (see `TownNavigation.inherit`).
export function townNavigation(world, previous = null) {
  world.updateMatrixWorld(true);
  const obstacles = [];
  // A removed or pending root takes everything beneath it out of the index.
  const collect = (root) => {
    if (root.userData.activation === 'removed' || root.userData.activation === 'pending') return;
    for (const o of root.userData.footprints ?? [])
      if (o.activation !== 'removed') obstacles.push(o);
    if (root.userData.walkObstacles) obstacles.push(...walkObstacleEntries(root));
    root.children.forEach(collect);
  };
  collect(world);
  const navigation = new TownNavigation(obstacles);
  if (previous) navigation.inherit(previous);
  return navigation;
}
// Footprints only one of the two lists holds, compared by shape and owner. Kept plots
// hand over the same objects, so most matches never compare their outlines.
function changedFootprints(before, after) {
  const known = new Map();
  for (const o of before) {
    const key = o.x * 8191 + o.z;
    if (!known.has(key)) known.set(key, []);
    known.get(key).push(o);
  }
  const changed = [];
  for (const o of after) {
    const candidates = known.get(o.x * 8191 + o.z);
    const at =
      candidates?.findIndex((p) => p === o || (p.owner === o.owner && sameShape(p, o))) ?? -1;
    if (at < 0) changed.push(o);
    else candidates.splice(at, 1);
  }
  for (const rest of known.values()) changed.push(...rest);
  return changed;
}
function sceneryOwner(root) {
  for (let node = root; node; node = node.parent)
    if (node.userData.navigationOwner) return node.userData.navigationOwner;
}
function walkObstacleEntries(root) {
  return (root.userData.walkObstacles ?? []).map((footprint) => {
    const p = root.localToWorld(new Vector3(footprint.x, 0, footprint.z));
    const scale = root.getWorldScale(new Vector3());
    return {
      x: p.x,
      z: p.z,
      y: p.y,
      radius: footprint.radius * Math.max(Math.abs(scale.x), Math.abs(scale.z)),
      height: footprint.height * Math.abs(scale.y),
      owner: root.userData.plot ? `plot:${root.userData.plot}` : sceneryOwner(root),
    };
  });
}
// Walk obstacles of one rebuilt scenery root, for `replaceOwner(root's owner, ...)`.
export function sceneryObstacles(root) {
  root.updateWorldMatrix(true, true);
  const obstacles = [];
  root.traverse((node) => obstacles.push(...walkObstacleEntries(node)));
  return obstacles;
}
const sameHeight = (o, p) => {
  // A ramp's next plank/support is higher than the previous foot position.
  // Treat the bridge deck as a walking surface while keeping its rails solid.
  if (
    o.owner === 'plot:bridge' &&
    Math.abs(p[2] - 7.5) < 0.9 &&
    p[1] >= bridgeDeckHeight(p[0]) + 0.04 &&
    o.y + o.height <= bridgeDeckHeight(o.x) + 0.2
  )
    return false;
  return p[1] + 1.65 > o.y && p[1] + 0.08 < o.y + o.height;
};
const ring = (o, margin, y) =>
  o.polygon
    ? o.polygon.map(([x, z], i, polygon) => {
        const previous = polygon[(i + polygon.length - 1) % polygon.length],
          next = polygon[(i + 1) % polygon.length];
        const edge1 = [x - previous[0], z - previous[1]],
          edge2 = [next[0] - x, next[1] - z];
        const winding =
          polygon.reduce((sum, p, j) => {
            const q = polygon[(j + 1) % polygon.length];
            return sum + p[0] * q[1] - q[0] * p[1];
          }, 0) >= 0
            ? 1
            : -1;
        const normal = ([dx, dz]) => {
          const length = Math.hypot(dx, dz) || 1;
          return [(winding * dz) / length, (-winding * dx) / length];
        };
        const n1 = normal(edge1),
          n2 = normal(edge2),
          denom = 1 + n1[0] * n2[0] + n1[1] * n2[1];
        const scale = (margin + 0.04) / Math.max(0.01, denom);
        return [x + (n1[0] + n2[0]) * scale, y, z + (n1[1] + n2[1]) * scale];
      })
    : Array.from({ length: SIDES }, (_, i) => {
        // Circumscribed polygon: chords, not just vertices, clear the footprint.
        const angle = (i * Math.PI * 2) / SIDES,
          r = (o.radius + margin + 0.035) / Math.cos(Math.PI / SIDES);
        return [o.x + Math.cos(angle) * r, y, o.z + Math.sin(angle) * r];
      });
export class TownNavigation {
  constructor(obstacles = []) {
    this.obstacles = obstacles;
    this.cells = new Map();
    this.routes = new WeakMap();
    this.plans = 0;
    this.prepared = new Map();
    this.reindex();
  }
  reindex() {
    this.revision = (this.revision ?? 0) + 1;
    this.detours = new Map();
    this.detourBounds = new Map();
    this.inherited = null;
    this.cells.clear();
    this.bounds = new WeakMap();
    for (const o of this.obstacles) this.index(o);
  }
  // A layout change builds a new index, but most streets around the town are untouched.
  // Detours the previous index searched stay available where no changed footprint reaches
  // the area they examined: the same rule `replaceOwner` applies to one plot. Each is
  // adopted when first asked for again, so detours no route uses end with this index.
  inherit(previous) {
    // Replaced before its own routes were planned again: carry over what it had not adopted.
    if (!previous.settled)
      for (const key of previous.inherited?.bounds.keys() ?? []) previous.inheritedDetour(key);
    const changed = changedFootprints(previous.obstacles, this.obstacles).map(obstacleBounds);
    this.inherited = { detours: previous.detours, bounds: previous.detourBounds, changed };
  }
  // The village has planned its routes on this index: whatever it left behind is unused.
  settle() {
    this.settled = true;
    this.inherited = null;
  }
  inheritedDetour(key) {
    const { detours, bounds, changed } = this.inherited ?? {};
    const area = bounds?.get(key);
    if (!area || this.detours.has(key) || changed.some((b) => overlaps(area, b))) return undefined;
    const path = detours.get(key);
    this.detours.set(key, path);
    this.detourBounds.set(key, area);
    return path;
  }
  index(o) {
    const bounds = obstacleBounds(o);
    this.bounds.set(o, bounds);
    forCells(bounds, (key) => {
      if (!this.cells.has(key)) this.cells.set(key, []);
      this.cells.get(key).push(o);
    });
  }
  unindex(o) {
    const bounds = this.bounds.get(o);
    if (!bounds) return;
    forCells(bounds, (key) => {
      const cell = this.cells.get(key);
      const at = cell?.indexOf(o) ?? -1;
      if (at >= 0) cell.splice(at, 1);
      if (cell && !cell.length) this.cells.delete(key);
    });
    this.bounds.delete(o);
  }
  // Called for every walker step: checks candidates in place, without collecting them.
  segment(a, b, margin = NPC_MARGIN) {
    return this.eachNearSegment(a, b, margin, (o) => sweptClear(o, a, b, margin));
  }
  // Re-index only this owner's cells. Detours and prepared routes are dropped only
  // where the changed footprints could affect them.
  replaceOwner(owner, entries, activation = 'completed') {
    const old = this.obstacles.filter((o) => o.owner === owner);
    const next = entries.map((entry) => ({ ...entry, owner, activation }));
    const kept = activation === 'removed' ? [] : next;
    // A reveal completing keeps its footprints; only labels such as activation change.
    if (old.length && old.length === kept.length && old.every((o, i) => sameShape(o, kept[i]))) {
      old.forEach((o, i) => Object.assign(o, kept[i]));
      return [];
    }
    this.obstacles = this.obstacles.filter((o) => o.owner !== owner);
    this.obstacles.push(...kept);
    for (const o of old) this.unindex(o);
    for (const o of kept) this.index(o);
    const previous = this.revision++;
    const changed = [...old, ...next];
    this.forgetDetours(changed.map(obstacleBounds));
    const region = changed.length
      ? {
          minX: Math.min(...changed.map((o) => o.x - o.radius)),
          maxX: Math.max(...changed.map((o) => o.x + o.radius)),
          minZ: Math.min(...changed.map((o) => o.z - o.radius)),
          maxZ: Math.max(...changed.map((o) => o.z + o.radius)),
        }
      : null;
    const invalidated = this.invalidateRegion(region);
    this.renewCertificates(previous, region);
    return invalidated;
  }
  // A prepared path whose own points stay clear of the changed footprints is still
  // clear: its certificate moves to the new revision. Walkers then re-check only the
  // routes near a new building, instead of every route in the same frame.
  renewCertificates(previous, region) {
    for (const { path } of this.prepared.values()) {
      const certificate = path.clearance;
      if (
        certificate?.navigation !== this ||
        certificate.revision !== previous ||
        !certificate.bounds ||
        (region && overlaps(certificate.bounds, region))
      )
        continue;
      certificate.revision = this.revision;
    }
  }
  forgetDetours(changed) {
    this.inherited?.changed.push(...changed);
    for (const [key, bounds] of this.detourBounds)
      if (changed.some((b) => overlaps(bounds, b))) {
        this.detourBounds.delete(key);
        this.detours.delete(key);
      }
  }
  invalidateRegion(bounds) {
    const ids = [];
    if (!bounds) return ids;
    for (const [id, record] of this.prepared) {
      const b = record.bounds;
      if (
        b.maxX < bounds.minX ||
        b.minX > bounds.maxX ||
        b.maxZ < bounds.minZ ||
        b.minZ > bounds.maxZ
      )
        continue;
      record.path.invalidated = true;
      record.variants?.delete(record.key);
      ids.push(id);
      this.prepared.delete(id);
    }
    return ids;
  }
  near(x, z) {
    return this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
  }
  nearbySegment(a, b, margin = NPC_MARGIN) {
    const found = new Set();
    this.eachNearSegment(a, b, margin, (o) => found.add(o));
    return [...found];
  }
  // Visits footprints near the swept segment at the walker's height until `visit`
  // returns false. A footprint spanning several cells may be visited more than once.
  // Only the cells along the segment are read, not its whole bounding box: a street leg
  // crossing the town diagonally would otherwise scan every building in it.
  eachNearSegment(a, b, margin, visit) {
    const minX = Math.min(a[0], b[0]) - margin - EPS,
      maxX = Math.max(a[0], b[0]) + margin + EPS,
      minZ = Math.min(a[2], b[2]) - margin - EPS,
      maxZ = Math.max(a[2], b[2]) + margin + EPS;
    const dx = b[0] - a[0],
      dz = b[2] - a[2],
      lengthSquared = dx * dx + dz * dz;
    for (let x = Math.floor(minX / CELL); x <= Math.floor(maxX / CELL); x++) {
      // The stretch of the segment within reach of this column of cells.
      let from = 0,
        to = 1;
      if (Math.abs(dx) > EPS) {
        const enter = (x * CELL - margin - EPS - a[0]) / dx,
          leave = ((x + 1) * CELL + margin + EPS - a[0]) / dx;
        from = Math.min(1, Math.max(0, Math.min(enter, leave)));
        to = Math.max(0, Math.min(1, Math.max(enter, leave)));
      }
      const z1 = a[2] + dz * from,
        z2 = a[2] + dz * to;
      const last = Math.floor((Math.max(z1, z2) + margin + EPS) / CELL);
      for (let z = Math.floor((Math.min(z1, z2) - margin - EPS) / CELL); z <= last; z++) {
        const cell = this.cells.get(cellKey(x, z));
        if (!cell) continue;
        for (const o of cell) {
          const bounds = this.bounds.get(o);
          if (bounds.maxX < minX || bounds.minX > maxX || bounds.maxZ < minZ || bounds.minZ > maxZ)
            continue;
          // Farther from the line than the circle around the footprint: clear.
          const t = Math.max(
            0,
            Math.min(1, ((bounds.x - a[0]) * dx + (bounds.z - a[2]) * dz) / (lengthSquared || 1)),
          );
          const gap = Math.hypot(bounds.x - a[0] - t * dx, bounds.z - a[2] - t * dz);
          if (gap > bounds.reach + margin + BOUNDS_SLACK) continue;
          if ((sameHeight(o, a) || sameHeight(o, b)) && !visit(o)) return false;
        }
      }
    }
    return true;
  }
  clear(p, margin = NPC_MARGIN) {
    const limit = margin - EPS;
    for (const o of this.near(p[0], p[2])) {
      if (!sameHeight(o, p)) continue;
      // A footprint lies inside its bounds: a point that far from the box is clear of
      // it without measuring every edge (the small slack covers rounding).
      const b = this.bounds.get(o);
      const dx = Math.max(b.minX - p[0], 0, p[0] - b.maxX),
        dz = Math.max(b.minZ - p[2], 0, p[2] - b.maxZ);
      if (Math.hypot(dx, dz) >= limit + BOUNDS_SLACK) continue;
      if (footprintDistance(o, p[0], p[2]) < limit) return false;
    }
    return true;
  }
  safePoint(p, margin = NPC_MARGIN, accept) {
    // Existing animal callers pass numeric/boolean trailing arguments, which
    // this two-argument API historically ignored. Only an actual function opts
    // into the new retained-actor candidate constraint.
    if (typeof accept !== 'function') accept = undefined;
    if (this.clear(p, margin) && (!accept || accept(p))) return p.slice();
    const candidates = this.near(p[0], p[2])
      .filter((o) => sameHeight(o, p))
      .flatMap((o) => ring(o, margin, p[1]));
    candidates.sort(
      (a, b) => Math.hypot(a[0] - p[0], a[2] - p[2]) - Math.hypot(b[0] - p[0], b[2] - p[2]),
    );
    return candidates.find((a) => this.clear(a, margin) && (!accept || accept(a))) ?? null;
  }
  detour(a, b, margin) {
    return finishWork(this.detourSteps(a, b, margin));
  }
  // The detour search in resumable steps (one yield per settled node).
  *detourSteps(a, b, margin) {
    const key = JSON.stringify([a, b, margin]);
    if (this.detours.has(key)) return this.detours.get(key);
    const inherited = this.inheritedDetour(key);
    if (inherited) return inherited;
    const revision = this.revision;
    const remember = (path) => {
      // Footprints changed while this search was paused: use it once, never cache it.
      if (this.revision !== revision) return path;
      this.detours.set(key, path);
      // Everything the search examined: a changed footprint outside this area
      // cannot block the cached path or open a better one.
      const area = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
      for (const p of [a, b, ...path]) extend(area, p[0], p[0], p[2], p[2]);
      for (const o of obstacles) {
        const bounds = this.bounds.get(o);
        if (bounds) extend(area, bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ);
      }
      const pad = margin + CELL;
      this.detourBounds.set(key, {
        minX: area.minX - pad,
        maxX: area.maxX + pad,
        minZ: area.minZ - pad,
        maxZ: area.maxZ + pad,
      });
      return path;
    };
    const obstacles = new Set(
      this.nearbySegment(a, b, margin).filter((o) => !sweptClear(o, a, b, margin)),
    );
    if (!obstacles.size) return [a, b];
    const nodes = [a, b];
    const search = function* () {
      const distances = nodes.map(() => Infinity),
        previous = nodes.map(() => -1),
        done = new Set();
      distances[0] = 0;
      while (done.size < nodes.length) {
        let at = -1;
        for (let n = 0; n < nodes.length; n++)
          if (!done.has(n) && (at < 0 || distances[n] < distances[at])) at = n;
        if (at < 0 || !Number.isFinite(distances[at])) break;
        yield;
        if (at === 1) {
          const path = [];
          for (let n = 1; n >= 0; n = previous[n]) path.unshift(nodes[n]);
          return path;
        }
        done.add(at);
        let checks = 0;
        for (let next = 0; next < nodes.length; next++) {
          if (done.has(next)) continue;
          const length = Math.hypot(nodes[at][0] - nodes[next][0], nodes[at][2] - nodes[next][2]);
          if (distances[at] + length >= distances[next]) continue;
          // Dense scenery gives each node many edges; pause between batches of checks.
          if (++checks % 24 === 0) yield;
          // Stops at the first blocking footprint instead of collecting every nearby one:
          // most candidate edges cross the town and are blocked early.
          if (!this.segment(nodes[at], nodes[next], margin)) continue;
          distances[next] = distances[at] + length;
          previous[next] = at;
        }
      }
      return null;
    };
    let frontier = [...obstacles];
    while (frontier.length) {
      const rings = [];
      for (const o of frontier) {
        const points = ring(o, margin, (a[1] + b[1]) / 2);
        rings.push(points);
        nodes.push(...points.filter((p) => this.clear(p, margin)));
        yield;
      }
      const path = yield* search.call(this);
      if (path) return remember(path);
      // Only expand a failed search. Adjacent obstacles may block its rings
      // without touching the direct line; include their outer routes as needed.
      frontier = [];
      for (const points of rings) {
        yield;
        for (let i = 0; i < points.length; i++) {
          const from = points[i],
            to = points[(i + 1) % points.length];
          for (const neighbour of this.nearbySegment(from, to, margin))
            if (!obstacles.has(neighbour) && !sweptClear(neighbour, from, to, margin)) {
              obstacles.add(neighbour);
              frontier.push(neighbour);
            }
        }
      }
    }
    // A blocked route stops at the last safe point; never fall through scenery.
    return remember([a]);
  }
  track(path, margin) {
    if (!path.points.length) return path;
    const xs = path.points.map((p) => p[0]),
      zs = path.points.map((p) => p[2]);
    // The certificate keeps the area its own points were checked in (a route's
    // prepared record may describe the route it was sampled from instead).
    const bounds = {
      minX: Math.min(...xs) - margin,
      maxX: Math.max(...xs) + margin,
      minZ: Math.min(...zs) - margin,
      maxZ: Math.max(...zs) + margin,
    };
    path.clearance = { navigation: this, revision: this.revision, margin, bounds };
    this.prepared.set(path, { path, bounds });
    return path;
  }
  plan(points, margin = NPC_MARGIN) {
    return finishWork(this.planSteps(points, margin));
  }
  // The same plan in resumable steps: one yield after each detour search, so a
  // cutscene can prepare its routes within a per-frame time budget.
  *planSteps(points, margin = NPC_MARGIN) {
    this.plans++;
    if (!points.length) return walkPath([]);
    const first = this.safePoint(points[0], margin);
    if (!first) return walkPath([]);
    const last = this.safePoint(points.at(-1), margin);
    if (!last) return walkPath([first]);
    const route = [first];
    // Anchors are the clear intermediate samples, then the end. Checking them as the
    // walk proceeds (not all up front) keeps each resumable step small.
    for (let i = 1; i < points.length; i++) {
      const p = i < points.length - 1 ? points[i] : last;
      if (i < points.length - 1) {
        if (i % 8 === 0) yield;
        if (!this.clear(p, margin)) continue;
      }
      if (Math.hypot(p[0] - route.at(-1)[0], p[2] - route.at(-1)[2]) < EPS) continue;
      const section = yield* this.detourSteps(route.at(-1), p, margin);
      yield;
      if (section.length < 2) {
        // If a loop is blocked, retrace the verified prefix. Repeating a truncated
        // loop would otherwise jump from its dead end back to the start.
        if (Math.hypot(...points[0].map((v, i) => v - points.at(-1)[i])) < EPS)
          route.push(...route.slice(0, -1).reverse());
        break;
      }
      route.push(...section.slice(1));
    }
    return this.track(walkPath(route), margin);
  }
  route(route, offset = 0, margin = NPC_MARGIN) {
    return finishWork(this.routeSteps(route, offset, margin));
  }
  // Resumable route(); both share one cache, so a warmed route is reused as is.
  *routeSteps(route, offset = 0, margin = NPC_MARGIN) {
    let variants = this.routes.get(route);
    if (!variants) {
      variants = new Map();
      this.routes.set(route, variants);
    }
    const key = `${offset}:${margin}`;
    if (variants.has(key)) return variants.get(key);
    const original = Array.isArray(route) ? prepareRoute(route) : route;
    const count = Math.max(1, Math.ceil(original.total / 0.4));
    const points = Array.from({ length: count + 1 }, (_, i) => {
      const p = routePose(original, (original.total * i) / count);
      return [p.x + Math.cos(p.heading) * offset, 0.07, p.z - Math.sin(p.heading) * offset];
    });
    const revision = this.revision;
    const path = yield* this.planSteps(points, margin);
    // A synchronous route() may have finished this variant while we were paused,
    // or footprints changed meanwhile; the next route() then plans afresh.
    if (variants.has(key) || this.revision !== revision) return variants.get(key) ?? path;
    variants.set(key, path);
    this.prepared.set(path, {
      path,
      variants,
      key,
      bounds: {
        minX: Math.min(...points.map((p) => p[0])) - margin,
        maxX: Math.max(...points.map((p) => p[0])) + margin,
        minZ: Math.min(...points.map((p) => p[2])) - margin,
        maxZ: Math.max(...points.map((p) => p[2])) + margin,
      },
    });
    return path;
  }
}

// Plans cutscene routes ahead of need within a small per-frame budget, measured in
// real time so slower devices take more frames instead of dropping one.
export class RouteWarmup {
  constructor(navigation, budget = 2, now = () => performance.now()) {
    Object.assign(this, { navigation, budget, now, queue: [], current: null });
  }
  // `due` orders the queue: the route needed soonest is planned first.
  add(route, due = 0, offset = 0, margin = NPC_MARGIN) {
    if (!this.navigation || !route) return;
    const at = this.queue.findIndex((entry) => entry.due > due);
    const entry = { args: [route, offset, margin], due };
    this.queue.splice(at < 0 ? this.queue.length : at, 0, entry);
  }
  get pending() {
    return this.queue.length + (this.current ? 1 : 0);
  }
  step() {
    if (!this.navigation) return;
    const end = this.now() + this.budget;
    do {
      if (!this.current) {
        const next = this.queue.shift();
        if (!next) return;
        this.current = this.navigation.routeSteps(...next.args);
      }
      if (this.current.next().done) this.current = null;
    } while (this.now() < end);
  }
}
export function walkPath(points) {
  const ends = [],
    headings = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(...points[i].map((v, j) => v - points[i - 1][j]));
    ends.push(total);
    headings.push(Math.atan2(points[i][0] - points[i - 1][0], points[i][2] - points[i - 1][2]));
  }
  const closed =
    points.length > 1 && Math.hypot(...points[0].map((v, i) => v - points.at(-1)[i])) < 1e-5;
  return { points, ends, headings, total, closed };
}
// Sample distance along verified edges. Open routes turn back at their ends;
// wrapping an open route would teleport an actor to the opposite endpoint.
export function routeStepPose(path, distance, out = {}) {
  const period = path.total * (path.closed ? 1 : 2);
  const along = period ? ((distance % period) + period) % period : 0;
  const returning = !path.closed && along > path.total;
  walkPose(path, path.total ? (returning ? period - along : along) / path.total : 0, out);
  if (returning) out.heading += Math.PI;
  return out;
}
export function routeDistanceAt(path, x, z) {
  let best = Infinity,
    distance = 0,
    before = 0;
  for (let i = 1; i < path.points.length; i++) {
    const a = path.points[i - 1],
      b = path.points[i],
      dx = b[0] - a[0],
      dz = b[2] - a[2],
      length = path.ends[i - 1] - before;
    const t = Math.max(
      0,
      Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1)),
    );
    const gap = Math.hypot(x - a[0] - dx * t, z - a[2] - dz * t);
    if (gap < best) {
      best = gap;
      distance = before + t * length;
    }
    before = path.ends[i - 1];
  }
  return distance;
}
// A reusable walkPose target that starts where the actor stands.
export const standingPose = (actor) => {
  const { x, y, z } = actor.root.position;
  return { x, y, z };
};
export function walkPose(path, progress, out = {}) {
  const { points, ends, headings, total } = path;
  if (points.length < 2) {
    if (points[0]) [out.x, out.y, out.z] = points[0];
    out.state = 'no-path';
    out.heading = 0;
    return out;
  }
  const distance = Math.max(0, Math.min(1, progress)) * total;
  let lo = 0,
    hi = ends.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ends[mid] < distance) lo = mid + 1;
    else hi = mid;
  }
  const before = lo ? ends[lo - 1] : 0,
    t = (distance - before) / (ends[lo] - before || 1),
    a = points[lo],
    b = points[lo + 1];
  out.x = a[0] + (b[0] - a[0]) * t;
  out.y = a[1] + (b[1] - a[1]) * t;
  out.z = a[2] + (b[2] - a[2]) * t;
  out.heading = headings[lo];
  // Ease facing only. Rounding the positions would cut inside the safe boundary.
  const length = ends[lo] - before,
    along = distance - before;
  const radius = Math.min(0.25, length / 3);
  if (radius && lo > 0 && along < radius)
    out.heading = easeHeading(headings[lo - 1], out.heading, 0.5 + along / (2 * radius));
  else if (radius && lo < headings.length - 1 && along > length - radius)
    out.heading = easeHeading(out.heading, headings[lo + 1], 0.5 - (length - along) / (2 * radius));
  return out;
}
function easeHeading(from, to, amount) {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * amount * amount * (3 - 2 * amount);
}
export function prepareActorWalk(d, actor, offset = 0.9) {
  if (
    !d.navigation ||
    (!d.navigation.obstacles.length && !actor.liveVisitor) ||
    actor.work ||
    (actor.manual && !actor.transportVisitor && !actor.liveVisitor)
  )
    return;
  if (actor.navigation === d.navigation && !actor.walkPath?.invalidated) return;
  const count = Math.max(8, Math.ceil(actor.curve.getLength() / 0.35));
  const door = actor.door ?? actor.curve.getPointAt(0);
  const points = Array.from({ length: count + 1 }, (_, i) => {
    const t = Math.min(0.999999, i / count),
      p = actor.curve.getPointAt(t),
      tangent = actor.curve.getTangentAt(t);
    let lane = offset * (actor.visitor ? Math.min(1, p.distanceTo(door) / 2) : 1);
    const crossing =
      Math.abs(p.x - BRIDGE.centerX) < BRIDGE.halfLength + 1.2 && Math.abs(p.z - BRIDGE.z) < 0.1;
    if (crossing) {
      // A full sidewalk offset intersects the bridge railings. The planner
      // would then drop every crest anchor and cut straight between ramps.
      // Join the narrower lane before climbing, keeping the full body margin.
      const blend = Math.min(1, (BRIDGE.halfLength + 1.2 - Math.abs(p.x - BRIDGE.centerX)) / 1.2);
      lane += (Math.min(lane, 0.4) - lane) * blend;
    }
    const x = p.x + tangent.z * lane,
      z = p.z - tangent.x * lane;
    return [x, crossing ? streetHeight(x, z) : p.y, z];
  });
  points[points.length - 1] = points[0].slice();
  // An itinerary later replaces walkPath; a patrol's beats keep its authored round.
  actor.walkPath = actor.routePath = d.navigation.plan(points);
  if (actor.motion)
    actor.motion.routeDistance = routeDistanceAt(actor.walkPath, actor.motion.x, actor.motion.z);
  actor.navigation = d.navigation;
  actor.walkSpeed ??= actor.curve.getLength() / actor.duration;
  actor.duration = actor.walkPath.total / (actor.walkSpeed || VILLAGER_WALK_SPEED);
  actor.duration = Math.max(0.1, actor.duration);
  actor.walkPose = standingPose(actor);
}

// Manual scene actors use the same index, including translated construction roots.
export function localWalk(d, parent, points, margin = NPC_MARGIN) {
  if (!d.navigation?.obstacles.length) return null;
  parent.updateWorldMatrix(true, false);
  const world = points.map(([x, z]) => parent.localToWorld(new Vector3(x, 0.08, z)).toArray());
  const path = d.navigation.plan(world, margin);
  return walkPath(path.points.map((p) => parent.worldToLocal(new Vector3(...p)).toArray()));
}
const placement = new Vector3();
export function placeSafely(d, root, margin = NPC_MARGIN, accept) {
  if (!d.navigation?.obstacles.length) return false;
  root.parent.updateWorldMatrix(true, false);
  placement.copy(root.position);
  root.parent.localToWorld(placement);
  const safe = d.navigation.safePoint(placement.toArray(), margin, accept);
  if (
    !safe ||
    Math.hypot(safe[0] - placement.x, safe[1] - placement.y, safe[2] - placement.z) < 1e-6
  )
    return false;
  root.position.copy(root.parent.worldToLocal(placement.fromArray(safe)));
  return true;
}

export function plotDoor(d, id, fallback) {
  const anchors = d.plotCache?.get(id)?.group.userData.navigationAnchors?.door;
  const point = anchors?.find((p) => !d.navigation || d.navigation.clear(p));
  return point ? [point[0], point[2]] : fallback;
}
