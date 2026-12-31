import type {
  CorridorId,
  RectXZ,
  RoomId,
  StationAreaId,
  StationMap,
  Vec3,
} from "./types.js";

const rect = (minX: number, maxX: number, minZ: number, maxZ: number): RectXZ => ({
  minX,
  maxX,
  minZ,
  maxZ,
});

export function createStationMap(): StationMap {
  const hub = { id: "hub" as const, label: "Central Hub", bounds: rect(-6, 6, -6, 6) };
  const hydro = {
    id: "hydroponics" as const,
    label: "North Hydroponics",
    bounds: rect(-6, 6, -32, -20),
  };
  const reactor = { id: "reactor" as const, label: "East Reactor", bounds: rect(20, 32, -6, 6) };
  const bio = { id: "bio-lab" as const, label: "South Bio-Lab", bounds: rect(-6, 6, 20, 32) };
  const comms = { id: "comms" as const, label: "West Comms", bounds: rect(-32, -20, -6, 6) };
  const corridors = [
    { id: "north-hall" as const, label: "North Hall", bounds: rect(-2, 2, -20, -6) },
    { id: "east-hall" as const, label: "East Hall", bounds: rect(6, 20, -2, 2) },
    { id: "south-hall" as const, label: "South Hall", bounds: rect(-2, 2, 6, 20) },
    { id: "west-hall" as const, label: "West Hall", bounds: rect(-20, -6, -2, 2) },
  ];
  return {
    bounds: rect(-32, 32, -32, 32),
    rooms: [hub, hydro, reactor, bio, comms],
    corridors,
    doorways: [
      { id: "hub-north", position: [0, 0, -6], connects: ["hub", "north-hall"] },
      { id: "hydroponics", position: [0, 0, -20], connects: ["north-hall", "hydroponics"] },
      { id: "hub-east", position: [6, 0, 0], connects: ["hub", "east-hall"] },
      { id: "reactor", position: [20, 0, 0], connects: ["east-hall", "reactor"] },
      { id: "hub-south", position: [0, 0, 6], connects: ["hub", "south-hall"] },
      { id: "bio-lab", position: [0, 0, 20], connects: ["south-hall", "bio-lab"] },
      { id: "hub-west", position: [-6, 0, 0], connects: ["hub", "west-hall"] },
      { id: "comms", position: [-20, 0, 0], connects: ["west-hall", "comms"] },
    ],
    obstacles: [
      {
        id: "hub-console",
        kind: "console",
        // Kept in a corner so every doorway-to-doorway route through the Hub is clear.
        bounds: rect(3, 5, -5, -3),
        blocksMovement: true,
        blocksSound: false,
      },
      {
        id: "hydro-rack-west",
        kind: "rack",
        bounds: rect(-5, -3, -30, -23),
        blocksMovement: true,
        blocksSound: true,
      },
      {
        id: "hydro-rack-east",
        kind: "rack",
        bounds: rect(3, 5, -30, -23),
        blocksMovement: true,
        blocksSound: true,
      },
      {
        id: "reactor-core",
        kind: "machinery",
        bounds: rect(24, 28, -2, 2),
        blocksMovement: true,
        blocksSound: true,
      },
      {
        id: "bio-bench-west",
        kind: "rack",
        bounds: rect(-5, -2.5, 23, 29),
        blocksMovement: true,
        blocksSound: true,
      },
      {
        id: "bio-bench-east",
        kind: "rack",
        bounds: rect(2.5, 5, 23, 29),
        blocksMovement: true,
        blocksSound: true,
      },
      {
        id: "comms-console",
        kind: "console",
        bounds: rect(-29, -27, -1, 1),
        blocksMovement: true,
        blocksSound: false,
      },
    ],
  };
}

export const DEFAULT_MAP = createStationMap();

export function pointInRect(position: Vec3, area: RectXZ): boolean {
  return (
    position[0] >= area.minX &&
    position[0] <= area.maxX &&
    position[2] >= area.minZ &&
    position[2] <= area.maxZ
  );
}

export function areaAt(map: StationMap, position: Vec3): StationAreaId | undefined {
  const room = map.rooms.find(({ bounds: area }) => pointInRect(position, area));
  if (room !== undefined) {
    return room.id;
  }
  return map.corridors.find(({ bounds: area }) => pointInRect(position, area))?.id;
}

export function roomAt(map: StationMap, position: Vec3): RoomId {
  const area = areaAt(map, position);
  if (area === undefined || area === "hub") {
    return "hub";
  }
  if (area.endsWith("-hall")) {
    const roomByHall: Record<CorridorId, RoomId> = {
      "north-hall": "hydroponics",
      "east-hall": "reactor",
      "south-hall": "bio-lab",
      "west-hall": "comms",
    };
    return roomByHall[area as CorridorId];
  }
  return area as RoomId;
}

export function distance2D(left: Vec3, right: Vec3): number {
  return Math.hypot(left[0] - right[0], left[2] - right[2]);
}

function pointRectDistanceSquared(point: Vec3, area: RectXZ): number {
  const dx = Math.max(area.minX - point[0], 0, point[0] - area.maxX);
  const dz = Math.max(area.minZ - point[2], 0, point[2] - area.maxZ);
  return dx * dx + dz * dz;
}

export function isPositionNavigable(map: StationMap, position: Vec3, radius = 0): boolean {
  const inGeometry = (point: Vec3): boolean => {
    for (const room of map.rooms) if (pointInRect(point, room.bounds)) return true;
    for (const corridor of map.corridors) if (pointInRect(point, corridor.bounds)) return true;
    return false;
  };
  if (!inGeometry(position)) {
    return false;
  }
  if (radius > 0) {
    // Sample the collision circle against the union of room/hall geometry.
    // Shrinking each rectangle independently would create artificial gaps at
    // every doorway where adjacent rectangles meet.
    for (let index = 0; index < 8; index += 1) {
      const angle = (index * Math.PI) / 4;
      const sample: Vec3 = [
        position[0] + Math.cos(angle) * radius,
        0,
        position[2] + Math.sin(angle) * radius,
      ];
      if (!inGeometry(sample)) {
        return false;
      }
    }
  }
  return !map.obstacles.some(
    (obstacle) =>
      obstacle.blocksMovement &&
      pointRectDistanceSquared(position, obstacle.bounds) < radius * radius + 1e-8,
  );
}

export function hasLineOfSight(map: StationMap, from: Vec3, to: Vec3): boolean {
  const fromArea = areaAt(map, from);
  const toArea = areaAt(map, to);
  if (fromArea !== undefined && fromArea === toArea) {
    return !map.obstacles.some(
      (obstacle) =>
        obstacle.blocksSound &&
        segmentIntersectsRect(from, to, obstacle.bounds, 0),
    );
  }
  const distance = distance2D(from, to);
  const samples = Math.max(1, Math.ceil(distance / 0.2));
  for (let index = 1; index < samples; index += 1) {
    const ratio = index / samples;
    const point: Vec3 = [
      from[0] + (to[0] - from[0]) * ratio,
      0,
      from[2] + (to[2] - from[2]) * ratio,
    ];
    if (
      areaAt(map, point) === undefined ||
      map.obstacles.some((obstacle) => obstacle.blocksSound && pointInRect(point, obstacle.bounds))
    ) {
      return false;
    }
  }
  return true;
}

function segmentIntersectsRect(from: Vec3, to: Vec3, area: RectXZ, padding: number): boolean {
  const minX = area.minX - padding;
  const maxX = area.maxX + padding;
  const minZ = area.minZ - padding;
  const maxZ = area.maxZ + padding;
  let low = 0;
  let high = 1;
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  for (const [origin, delta, minimum, maximum] of [
    [from[0], dx, minX, maxX],
    [from[2], dz, minZ, maxZ],
  ]) {
    if (Math.abs(delta) < 1e-12) {
      if (origin < minimum || origin > maximum) return false;
      continue;
    }
    const first = (minimum - origin) / delta;
    const second = (maximum - origin) / delta;
    low = Math.max(low, Math.min(first, second));
    high = Math.min(high, Math.max(first, second));
    if (low > high) return false;
  }
  return high >= 0 && low <= 1;
}

function hasWalkableLine(map: StationMap, from: Vec3, to: Vec3, radius: number): boolean {
  const fromArea = areaAt(map, from);
  const toArea = areaAt(map, to);
  if (fromArea !== undefined && fromArea === toArea) {
    return !map.obstacles.some(
      (obstacle) =>
        obstacle.blocksMovement &&
        segmentIntersectsRect(from, to, obstacle.bounds, radius),
    );
  }
  const distance = distance2D(from, to);
  const samples = Math.max(1, Math.ceil(distance / 0.2));
  for (let index = 0; index <= samples; index += 1) {
    const ratio = index / samples;
    const point: Vec3 = [
      from[0] + (to[0] - from[0]) * ratio,
      0,
      from[2] + (to[2] - from[2]) * ratio,
    ];
    if (!isPositionNavigable(map, point, radius)) return false;
  }
  return true;
}

export interface Route {
  readonly points: readonly Vec3[];
  readonly distance: number;
}

class MinHeap<T> {
  private readonly values: { value: T; score: number }[] = [];

  get size(): number {
    return this.values.length;
  }

  push(value: T, score: number): void {
    const entry = { value, score };
    this.values.push(entry);
    let index = this.values.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.values[parent]!.score <= score) break;
      this.values[index] = this.values[parent]!;
      index = parent;
    }
    this.values[index] = entry;
  }

  pop(): T | undefined {
    const first = this.values[0];
    const last = this.values.pop();
    if (this.values.length > 0 && last !== undefined) {
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        if (left >= this.values.length) break;
        let child = left;
        if (right < this.values.length && this.values[right]!.score < this.values[left]!.score) {
          child = right;
        }
        if (this.values[child]!.score >= last.score) break;
        this.values[index] = this.values[child]!;
        index = child;
      }
      this.values[index] = last;
    }
    return first?.value;
  }
}

const GRID_STEP = 0.5;
const gridKey = (x: number, z: number): string => `${x},${z}`;
const toGrid = (value: number): number => Math.round(value / GRID_STEP);

interface NavigationGrid {
  readonly min: number;
  readonly width: number;
  readonly depth: number;
  readonly walkable: Uint8Array;
}

const navigationGrids = new WeakMap<StationMap, Map<number, NavigationGrid>>();

function getNavigationGrid(map: StationMap, radius: number): NavigationGrid {
  let byRadius = navigationGrids.get(map);
  if (byRadius === undefined) {
    byRadius = new Map();
    navigationGrids.set(map, byRadius);
  }
  const cached = byRadius.get(radius);
  if (cached !== undefined) return cached;
  const min = Math.round(map.bounds.minX / GRID_STEP);
  const maxX = Math.round(map.bounds.maxX / GRID_STEP);
  const maxZ = Math.round(map.bounds.maxZ / GRID_STEP);
  const width = maxX - min + 1;
  const depth = maxZ - min + 1;
  const walkable = new Uint8Array(width * depth);
  for (let x = 0; x < width; x += 1) {
    for (let z = 0; z < depth; z += 1) {
      const cell: Vec3 = [(min + x) * GRID_STEP, 0, (min + z) * GRID_STEP];
      if (isPositionNavigable(map, cell, radius)) {
        walkable[x * depth + z] = 1;
      }
    }
  }
  const grid = { min, width, depth, walkable };
  byRadius.set(radius, grid);
  return grid;
}

const cachedRoutes = new WeakMap<StationMap, Map<string, Route>>();

/** A* route used by acoustics and developer reachability validation. */
export function findRoute(map: StationMap, from: Vec3, to: Vec3, radius = 0.3): Route | undefined {
  if (!isPositionNavigable(map, from, radius) || !isPositionNavigable(map, to, radius)) {
    return undefined;
  }
  const routeKey = `${radius}:${toGrid(from[0])},${toGrid(from[2])}:${toGrid(to[0])},${toGrid(to[2])}`;
  let mapRoutes = cachedRoutes.get(map);
  if (mapRoutes === undefined) {
    mapRoutes = new Map();
    cachedRoutes.set(map, mapRoutes);
  }
  if (mapRoutes.has(routeKey)) {
    const cached = mapRoutes.get(routeKey);
    if (cached !== undefined) {
      const points = [...cached.points];
      points[0] = from;
      points[points.length - 1] = to;
      const firstSegmentClear = points.length < 2 || hasWalkableLine(map, points[0]!, points[1]!, radius);
      const lastSegmentClear = points.length < 2 || hasWalkableLine(map, points[points.length - 2]!, points.at(-1)!, radius);
      if (firstSegmentClear && lastSegmentClear) {
        let distance = 0;
        for (let index = 1; index < points.length; index += 1) {
          distance += distance2D(points[index - 1]!, points[index]!);
        }
        return { points, distance };
      }
      mapRoutes.delete(routeKey);
    }
  }
  if (hasWalkableLine(map, from, to, radius)) {
    const direct = { points: [from, to], distance: distance2D(from, to) };
    mapRoutes.set(routeKey, direct);
    return direct;
  }
  const grid = getNavigationGrid(map, radius);
  const start = { x: toGrid(from[0]), z: toGrid(from[2]) };
  const goal = { x: toGrid(to[0]), z: toGrid(to[2]) };
  const keyOf = (cell: { x: number; z: number }) => gridKey(cell.x, cell.z);
  const directions = [
    [0, -1, 1], [1, 0, 1], [0, 1, 1], [-1, 0, 1],
    [1, -1, Math.SQRT2], [1, 1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
  ] as const;
  const gridIndex = (cell: { x: number; z: number }): number => {
    const x = cell.x - grid.min;
    const z = cell.z - grid.min;
    if (x < 0 || z < 0 || x >= grid.width || z >= grid.depth) return -1;
    return x * grid.depth + z;
  };
  const gridWalkable = (cell: { x: number; z: number }): boolean => {
    const index = gridIndex(cell);
    return index >= 0 && grid.walkable[index] === 1;
  };
  const nearestWalkable = (origin: { x: number; z: number }): { x: number; z: number } | undefined => {
    if (gridWalkable(origin)) return origin;
    for (let radius = 1; radius <= 4; radius += 1) {
      const candidates: { x: number; z: number; distance: number }[] = [];
      for (let dx = -radius; dx <= radius; dx += 1) {
        for (let dz = -radius; dz <= radius; dz += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
          const candidate = { x: origin.x + dx, z: origin.z + dz };
          if (gridWalkable(candidate)) candidates.push({ ...candidate, distance: dx * dx + dz * dz });
        }
      }
      candidates.sort((left, right) => left.distance - right.distance);
      if (candidates[0] !== undefined) return { x: candidates[0].x, z: candidates[0].z };
    }
    return undefined;
  };
  const snappedStart = nearestWalkable(start);
  const snappedGoal = nearestWalkable(goal);
  if (snappedStart === undefined || snappedGoal === undefined) {
    return undefined;
  }
  start.x = snappedStart.x;
  start.z = snappedStart.z;
  goal.x = snappedGoal.x;
  goal.z = snappedGoal.z;
  const startKey = keyOf(start);
  const goalKey = keyOf(goal);
  const open = new MinHeap<{ x: number; z: number }>();
  const previous = new Map<string, string>();
  const cells = new Map<string, { x: number; z: number }>([[startKey, start]]);
  const scores = new Map<string, number>([[startKey, 0]]);
  open.push(start, distance2D(from, to));
  let found = false;
  let expansions = 0;
  while (open.size > 0 && expansions < 20_000) {
    const current = open.pop()!;
    const currentKey = keyOf(current);
    if (currentKey === goalKey) {
      found = true;
      break;
    }
    expansions += 1;
    const currentCost = scores.get(currentKey)!;
    for (const [dx, dz, multiplier] of directions) {
      const next = { x: current.x + dx, z: current.z + dz };
      const nextKey = keyOf(next);
      if (!gridWalkable(next)) continue;
      if (dx !== 0 && dz !== 0) {
        if (!gridWalkable({ x: next.x, z: current.z }) || !gridWalkable({ x: current.x, z: next.z })) continue;
      }
      const nextCost = currentCost + GRID_STEP * multiplier;
      if (nextCost >= (scores.get(nextKey) ?? Number.POSITIVE_INFINITY)) continue;
      scores.set(nextKey, nextCost);
      previous.set(nextKey, currentKey);
      cells.set(nextKey, next);
      open.push(next, nextCost + distance2D([next.x * GRID_STEP, 0, next.z * GRID_STEP], to));
    }
  }
  if (!found) {
    return undefined;
  }
  const path: Vec3[] = [];
  let current: string | undefined = goalKey;
  while (current !== undefined) {
    const cell = cells.get(current)!;
    path.push([cell.x * GRID_STEP, 0, cell.z * GRID_STEP]);
    if (current === startKey) break;
    current = previous.get(current);
  }
  path.reverse();
  const points: Vec3[] = [from, ...path.slice(1, -1), to];
  let distance = 0;
  for (let index = 1; index < points.length; index += 1) {
    distance += distance2D(points[index - 1]!, points[index]!);
  }
  const result = { points, distance };
  mapRoutes.set(routeKey, result);
  return result;
}

export function corridorRoom(id: CorridorId): RoomId {
  const mapping: Record<CorridorId, RoomId> = {
    "north-hall": "hydroponics",
    "east-hall": "reactor",
    "south-hall": "bio-lab",
    "west-hall": "comms",
  };
  return mapping[id];
}
