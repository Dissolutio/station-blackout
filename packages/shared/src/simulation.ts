import {
  areaAt,
  corridorRoom,
  DEFAULT_MAP,
  distance2D,
  findRoute,
  hasLineOfSight,
  isPositionNavigable,
  roomAt,
} from "./map.js";
import { scan } from "./scan.js";
import { AUDIO_TUNING, mergeTuning, TUNING } from "./tuning.js";
import type {
  AudioScene,
  CreateGameOptions,
  CorridorId,
  GameDebugControls,
  GameEvent,
  GamePhase,
  GameState,
  GameTuning,
  LeakState,
  PlayerInput,
  PlayerState,
  RectXZ,
  RoomId,
  StationAreaId,
  UpgradeKind,
  Vec3,
} from "./types.js";

const TWO_PI = 2 * Math.PI;
const FIXED_DT = 1 / 20;
const LEAK_ROOMS: readonly StationAreaId[] = [
  "hydroponics",
  "reactor",
  "bio-lab",
  "comms",
  "north-hall",
  "east-hall",
  "south-hall",
  "west-hall",
];
const BAY_ROOMS: readonly RoomId[] = ["hydroponics", "reactor", "bio-lab", "comms"];

function normalizeAngle(angle: number): number {
  let result = angle % TWO_PI;
  if (result > Math.PI) result -= TWO_PI;
  if (result < -Math.PI) result += TWO_PI;
  return result;
}

function randomStep(seed: number): { value: number; state: number } {
  let state = seed >>> 0 || 0x6d2b79f5;
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  state >>>= 0;
  return { value: state / 0x1_0000_0000, state };
}

function draw(state: { rngState: number }): number {
  const next = randomStep(state.rngState);
  state.rngState = next.state;
  return next.value;
}

function shuffle<T>(values: readonly T[], randomState: { rngState: number }): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(draw(randomState) * (index + 1));
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}

function roomBounds(map: GameState["map"], room: StationAreaId): RectXZ {
  const area = [...map.rooms, ...map.corridors].find((candidate) => candidate.id === room);
  if (area === undefined) {
    throw new Error(`Unknown station area: ${room}`);
  }
  return area.bounds;
}

function randomPositionInRoom(
  map: GameState["map"],
  room: StationAreaId,
  rng: { rngState: number },
  playerRadius: number,
): Vec3 {
  const bounds = roomBounds(map, room);
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const x = bounds.minX + 1 + draw(rng) * Math.max(0.1, bounds.maxX - bounds.minX - 2);
    const z = bounds.minZ + 1 + draw(rng) * Math.max(0.1, bounds.maxZ - bounds.minZ - 2);
    const position: Vec3 = [x, 0, z];
    if (isPositionNavigable(map, position, playerRadius)) {
      return position;
    }
  }
  const center: Vec3 = [
    (bounds.minX + bounds.maxX) / 2,
    0,
    (bounds.minZ + bounds.maxZ) / 2,
  ];
  if (!isPositionNavigable(map, center, playerRadius)) {
    throw new Error(`No accessible spawn location in ${room}`);
  }
  return center;
}

function createLeaks(
  map: GameState["map"],
  rng: { rngState: number },
  mode: GameState["mode"],
  tuning: GameTuning,
): { leaks: LeakState[]; forecastRooms: RoomId[] } {
  const firstRoom: RoomId = draw(rng) < 0.5 ? "hydroponics" : "reactor";
  const forecastOther = shuffle(BAY_ROOMS.filter((room) => room !== firstRoom), rng)[0]!;
  const forecastRooms: RoomId[] = [firstRoom, forecastOther];
  const count = mode === "practice" ? 1 : 4;
  const remaining = shuffle(LEAK_ROOMS.filter((room) => room !== firstRoom), rng);
  const selectedRooms = [firstRoom, ...remaining.slice(0, count - 1)];
  const leaks = selectedRooms.map((room, index) => ({
    id: `leak-${index + 1}`,
    position: randomPositionInRoom(map, room, rng, tuning.playerRadius),
    room,
    drainRate: tuning.leakDrainMin,
    spawnAt: mode === "practice" ? 0 : index * tuning.leakSpawnInterval,
    active: mode === "practice" && index === 0,
    sealed: false,
    activeElapsed: 0,
    sealProgress: 0,
    foundBy: [],
  }));
  return { leaks, forecastRooms };
}

function createUpgrades(map: GameState["map"], playerRadius: number): GameState["upgrades"] {
  const specs: readonly { kind: UpgradeKind; room: RoomId; position: Vec3 }[] = [
    { kind: "hydro", room: "hydroponics", position: [0, 0, -24] },
    { kind: "reactor", room: "reactor", position: [30, 0, 0] },
    { kind: "bio", room: "bio-lab", position: [0, 0, 30] },
    { kind: "comms", room: "comms", position: [-24, 0, 0] },
  ];
  for (const upgrade of specs) {
    if (!isPositionNavigable(map, upgrade.position, playerRadius)) {
      throw new Error(`Upgrade ${upgrade.kind} is not reachable`);
    }
  }
  return specs.map((spec) => ({
    id: `upgrade-${spec.kind}`,
    kind: spec.kind,
    room: spec.room,
    position: spec.position,
    collected: false,
  }));
}

const PLAYER_SPAWNS: readonly Vec3[] = [
  [0, 0, 4],
  [2.2, 0, 4],
  [-2.2, 0, 4],
  [0, 0, 2.2],
];

export function createGameState(seed: number, options: CreateGameOptions = {}): GameState {
  const mode = options.mode ?? "standard";
  const tuning = mergeTuning(options.tuning);
  const rng = { rngState: seed >>> 0 || 0x6d2b79f5 };
  const map = DEFAULT_MAP;
  const { leaks, forecastRooms } = createLeaks(map, rng, mode, tuning);
  const playerCount = Math.max(1, Math.min(4, options.playerCount ?? 1));
  const players: PlayerState[] = PLAYER_SPAWNS.slice(0, playerCount).map((position, index) => ({
    id: `player-${index + 1}`,
    position,
    heading: 0,
    room: "hub",
    upgrades: [],
    interaction: { kind: null, targetId: null, progress: 0 },
    scanRange: tuning.normalScanRange,
    scanPulse: 0,
    scanHeld: false,
    moveBlocked: false,
    communicatorMode: "outside",
  }));
  return {
    seed: seed >>> 0,
    rngState: rng.rngState,
    tick: 0,
    accumulator: 0,
    mode,
    phase: mode === "practice" ? "practice" : "prep",
    elapsed: 0,
    phaseElapsed: 0,
    emergencyElapsed: 0,
    integrity: tuning.initialIntegrity,
    players,
    leaks,
    upgrades: createUpgrades(map, tuning.playerRadius),
    map,
    stats: {
      scans: 0,
      collisions: 0,
      collisionTimes: [],
      leaksFound: 0,
      leaksSealed: 0,
      upgradesCollected: 0,
      scanTimes: [],
      findTimes: [],
      sealTimes: [],
      startedAt: 0,
    },
    tuning,
    timeScale: tuning.timeScale,
    forecastRooms,
    communicatorText: "",
    communicatorTimer: 0,
    klaxonPlayed: false,
    nextPipAt: mode === "practice" ? 1_000_000_000 : 0,
  };
}

export function setTuning(state: GameState, overrides: Partial<GameTuning>): GameState {
  const tuning = mergeTuning({ ...state.tuning, ...overrides });
  return { ...state, tuning, timeScale: tuning.timeScale };
}

export function resetTuning(state: GameState): GameState {
  return { ...state, tuning: TUNING, timeScale: TUNING.timeScale };
}

function withPlayer(
  players: readonly PlayerState[],
  id: string,
  update: (player: PlayerState) => PlayerState,
): PlayerState[] {
  return players.map((player) => (player.id === id ? update(player) : player));
}

function recordLeakDiscovery(
  state: GameState,
  leakIds: ReadonlySet<string>,
  playerId: string,
  tick: number,
  events: GameEvent[],
): GameState {
  const firstFindTimes: number[] = [];
  const leaks = state.leaks.map((leak) => {
    if (!leakIds.has(leak.id) || !leak.active || leak.sealed || leak.foundBy.includes(playerId)) {
      return leak;
    }
    if (leak.foundBy.length === 0) {
      firstFindTimes.push(leak.activeElapsed);
      events.push({
        type: "leak-found",
        tick,
        playerId,
        leakId: leak.id,
        timeSinceOpen: leak.activeElapsed,
      });
    }
    return { ...leak, foundBy: [...leak.foundBy, playerId] };
  });
  return {
    ...state,
    leaks,
    stats: {
      ...state.stats,
      leaksFound: state.stats.leaksFound + firstFindTimes.length,
      findTimes: [...state.stats.findTimes, ...firstFindTimes],
    },
  };
}

function vectorToTarget(from: Vec3, to: Vec3): { x: number; z: number; distance: number } {
  const x = to[0] - from[0];
  const z = to[2] - from[2];
  const distance = Math.hypot(x, z);
  return distance > 0
    ? { x: x / distance, z: z / distance, distance }
    : { x: 0, z: 0, distance: 0 };
}

function visiblePosition(map: GameState["map"], from: Vec3, to: Vec3): boolean {
  return hasLineOfSight(map, from, to);
}

function apparentAlongRoute(
  state: GameState,
  route: readonly Vec3[],
  start: Vec3,
  target: Vec3,
  targetArea: StationAreaId,
  occluded: boolean,
): Vec3 {
  if (!occluded) return target;
  return firstDoorwayOnRoute(state, route, start, targetArea) ?? route[1] ?? target;
}

function ambienceRoom(area: StationAreaId): RoomId {
  return area.endsWith("-hall") ? corridorRoom(area as CorridorId) : area as RoomId;
}

function getAmbienceSources(
  state: GameState,
  player: PlayerState,
): AudioScene["ambienceSources"] {
  const area = areaAt(state.map, player.position);
  if (area === undefined) return [];
  const sources: AudioScene["ambienceSources"][number][] = [{
    id: `ambience-${area}`,
    area,
    room: ambienceRoom(area),
    apparentPosition: player.position,
    pathDistance: 0,
    occluded: false,
    gain: 1,
  }];
  for (const doorway of state.map.doorways) {
    if (!doorway.connects.includes(area)) continue;
    const adjacent = doorway.connects.find((connected) => connected !== area);
    if (adjacent === undefined) continue;
    const route = findRoute(
      state.map,
      player.position,
      doorway.position,
      state.tuning.playerRadius,
    );
    if (route === undefined) continue;
    sources.push({
      id: `ambience-${adjacent}`,
      area: adjacent,
      room: ambienceRoom(adjacent),
      apparentPosition: doorway.position,
      pathDistance: route.distance,
      occluded: !hasLineOfSight(state.map, player.position, doorway.position),
      gain: AUDIO_TUNING.adjacentAmbienceGain,
    });
  }
  return sources;
}

export function getAudioScene(state: GameState, playerId: string): AudioScene {
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (player === undefined) throw new Error(`Unknown player: ${playerId}`);
  const leaks: AudioScene["leaks"][number][] = [];
  const interactives: AudioScene["interactives"][number][] = [];
  let aim: AudioScene["aim"];

  for (const leak of state.leaks) {
    if (!leak.active || leak.sealed) continue;
    const route = findRoute(state.map, player.position, leak.position, state.tuning.playerRadius);
    if (route === undefined || route.distance > state.tuning.audioHearingRange) continue;
    const occluded = !visiblePosition(state.map, player.position, leak.position);
    const apparentPosition = apparentAlongRoute(
      state,
      route.points,
      player.position,
      leak.position,
      leak.room,
      occluded,
    );
    const bearing = vectorToTarget(player.position, apparentPosition);
    const leakUrgency = Math.min(1, leak.activeElapsed / state.tuning.leakDuration);
    leaks.push({
      id: leak.id,
      apparentPosition,
      bearing: { x: bearing.x, z: bearing.z },
      pathDistance: route.distance,
      occluded,
      urgency: leakUrgency,
      sealProgress: leak.sealProgress,
    });
    interactives.push({
      id: leak.id,
      kind: "leak",
      apparentPosition,
      bearing: { x: bearing.x, z: bearing.z },
      pathDistance: route.distance,
      occluded,
      urgency: leakUrgency,
      progress: leak.sealProgress,
    });
  }
  if (state.phase === "prep") {
    for (const upgrade of state.upgrades) {
      if (upgrade.collected) continue;
      const route = findRoute(state.map, player.position, upgrade.position, state.tuning.playerRadius);
      if (route === undefined || route.distance > state.tuning.audioHearingRange) continue;
      const occluded = !visiblePosition(state.map, player.position, upgrade.position);
      const apparentPosition = apparentAlongRoute(
        state,
        route.points,
        player.position,
        upgrade.position,
        upgrade.room,
        occluded,
      );
      const bearing = vectorToTarget(player.position, apparentPosition);
      interactives.push({
        id: upgrade.id,
        kind: "upgrade",
        apparentPosition,
        bearing: { x: bearing.x, z: bearing.z },
        pathDistance: route.distance,
        occluded,
        urgency: 0,
        progress: 0,
      });
    }
  }
  leaks.sort((left, right) => left.pathDistance - right.pathDistance);
  interactives.sort((left, right) => left.pathDistance - right.pathDistance);
  const closestInteractive = interactives[0];
  if (closestInteractive !== undefined) {
    const angle = normalizeAngle(
      Math.atan2(
        closestInteractive.apparentPosition[0] - player.position[0],
        -(closestInteractive.apparentPosition[2] - player.position[2]),
      ) - player.heading,
    );
    aim = {
      angleDegrees: (angle * 180) / Math.PI,
      position: closestInteractive.apparentPosition,
    };
  }
  return {
    tick: state.tick,
    listener: {
      id: player.id,
      position: player.position,
      forward: [Math.sin(player.heading), 0, -Math.cos(player.heading)],
      up: [0, 1, 0],
    },
    leaks,
    interactives,
    ambienceSources: getAmbienceSources(state, player),
    room: player.room,
    ambienceGain: areaAt(state.map, player.position)?.endsWith("-hall")
      ? AUDIO_TUNING.wallGainFactor
      : 1,
    klaxonActive: state.phase === "klaxon",
    ...(aim === undefined ? {} : { aim }),
    speechActive: player.communicatorMode === "inside" && state.communicatorTimer > 0,
    speechIntelligible: player.communicatorMode === "inside",
    ...(player.communicatorMode === "inside" && state.communicatorTimer > 0
      ? { speechText: state.communicatorText }
      : {}),
    communicatorMode: player.communicatorMode,
    worldMuffle: player.communicatorMode === "inside" ? 0.55 : 1,
  };
}

function firstDoorwayOnRoute(
  state: GameState,
  route: readonly Vec3[],
  start: Vec3,
  targetArea: StationAreaId,
): Vec3 | undefined {
  const startArea = areaAt(state.map, start);
  if (startArea === undefined || startArea === targetArea) {
    return route.length > 1 ? route[1] : undefined;
  }
  const queue = [startArea];
  const previous = new Map<StationAreaId, { area: StationAreaId; doorway: Vec3 }>();
  const visited = new Set<StationAreaId>([startArea]);
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor]!;
    if (current === targetArea) break;
    for (const doorway of state.map.doorways) {
      const next = doorway.connects.find((area) => area !== current);
      if (next === undefined || !doorway.connects.includes(current) || visited.has(next)) continue;
      visited.add(next);
      previous.set(next, { area: current, doorway: doorway.position });
      queue.push(next);
    }
  }
  if (!visited.has(targetArea)) return route.length > 1 ? route[1] : undefined;
  let area = targetArea;
  let edge = previous.get(area);
  while (edge !== undefined && edge.area !== startArea) {
    area = edge.area;
    edge = previous.get(area);
  }
  return edge?.doorway;
}

function describeRoom(room: StationAreaId): string {
  const labels: Record<StationAreaId, string> = {
    hub: "Central Hub",
    hydroponics: "Hydroponics",
    reactor: "Reactor",
    "bio-lab": "Bio-Lab",
    comms: "Comms",
    "north-hall": "North Hall",
    "east-hall": "East Hall",
    "south-hall": "South Hall",
    "west-hall": "West Hall",
  };
  return labels[room];
}

function canInteract(
  player: PlayerState,
  target: Vec3,
  maxDistance: number,
  maxAngleDegrees: number,
): boolean {
  if (distance2D(player.position, target) > maxDistance) return false;
  const targetAngle = Math.atan2(target[0] - player.position[0], -(target[2] - player.position[2]));
  return Math.abs(normalizeAngle(targetAngle - player.heading)) <= (maxAngleDegrees * Math.PI) / 180;
}

function chooseInteractionTarget(
  state: GameState,
  player: PlayerState,
): { kind: "seal" | "upgrade"; id: string; position: Vec3 } | undefined {
  const eligibleLeak = state.leaks
    .filter((leak) => leak.active && !leak.sealed &&
      canInteract(player, leak.position, state.tuning.sealDistance, state.tuning.sealFacingDegrees))
    .sort((left, right) => distance2D(player.position, left.position) - distance2D(player.position, right.position))[0];
  if (eligibleLeak !== undefined) {
    return { kind: "seal", id: eligibleLeak.id, position: eligibleLeak.position };
  }
  const upgrade = state.upgrades.find((item) =>
    !item.collected &&
    canInteract(player, item.position, state.tuning.upgradeDistance, state.tuning.upgradeFacingDegrees),
  );
  if (upgrade !== undefined) {
    return { kind: "upgrade", id: upgrade.id, position: upgrade.position };
  }
  return undefined;
}

function changePhase(state: GameState, phase: GamePhase, events: GameEvent[]): GameState {
  if (phase === state.phase) return state;
  events.push({ type: "phase-changed", tick: state.tick + 1, phase });
  return { ...state, phase, phaseElapsed: 0 };
}

function applyDebug(state: GameState, debug: GameDebugControls | undefined, events: GameEvent[]): GameState {
  if (debug === undefined) return state;
  let next = state;
  if (debug.timeScale !== undefined && Number.isFinite(debug.timeScale)) {
    next = { ...next, timeScale: Math.max(0.05, Math.min(16, debug.timeScale)) };
  }
  if (debug.skipToPhase !== undefined && debug.skipToPhase !== "paused") {
    next = { ...next, phase: debug.skipToPhase, phaseElapsed: 0 };
    if (debug.skipToPhase === "emergency") {
      next = { ...next, emergencyElapsed: 0 };
    }
    events.push({ type: "phase-changed", tick: next.tick, phase: debug.skipToPhase });
  }
  return next;
}

function buildStatus(state: GameState): string {
  const active = state.leaks.filter((leak) => leak.active && !leak.sealed);
  const sealed = state.leaks.filter((leak) => leak.sealed).length;
  const worst = [...active].sort((left, right) => urgency(right, state) - urgency(left, state))[0];
  return worst === undefined
    ? `Integrity ${state.integrity.toFixed(1)} percent. ${sealed} leaks sealed.`
    : `Integrity ${state.integrity.toFixed(1)} percent. ${sealed} leaks sealed. Priority leak in ${describeRoom(worst.room)}.`;
}

function urgency(leak: LeakState, state: GameState): number {
  return Math.min(1, leak.activeElapsed / state.tuning.leakDuration);
}

function emitMessage(
  state: GameState,
  tick: number,
  playerId: string,
  text: string,
  events: GameEvent[],
  type: "communication" | "status",
): GameState {
  events.push({ type, tick, playerId, text });
  return { ...state, communicatorText: text, communicatorTimer: 3 };
}

function applyPlayerInput(
  state: GameState,
  playerId: string,
  input: PlayerInput,
  dt: number,
  events: GameEvent[],
): GameState {
  let player = state.players.find((candidate) => candidate.id === playerId);
  if (player === undefined) return state;
  let next = state;
  if (input.turnSteps) {
    const heading = normalizeAngle(
      player.heading + input.turnSteps * (state.tuning.turnStepDegrees * Math.PI) / 180,
    );
    next = { ...next, players: withPlayer(next.players, playerId, (current) => ({ ...current, heading })) };
    player = next.players.find((candidate) => candidate.id === playerId)!;
  }
  const forward = input.move ?? 0;
  const strafe = input.strafe ?? 0;
  if (forward !== 0 || strafe !== 0) {
    const hasHydro = player.upgrades.includes("hydro");
    const speed = state.tuning.moveSpeed * (hasHydro ? 1.25 : 1);
    const fx = Math.sin(player.heading);
    const fz = -Math.cos(player.heading);
    const rx = Math.cos(player.heading);
    const rz = Math.sin(player.heading);
    const magnitude = Math.hypot(forward, strafe) || 1;
    const deltaX = ((fx * forward + rx * strafe) / magnitude) * speed * dt;
    const deltaZ = ((fz * forward + rz * strafe) / magnitude) * speed * dt;
    const candidateX: Vec3 = [player.position[0] + deltaX, 0, player.position[2]];
    const candidateZ: Vec3 = [player.position[0], 0, player.position[2] + deltaZ];
    let position = player.position;
    let blockedNormal: { x: number; z: number } | undefined;
    if (isPositionNavigable(state.map, candidateX, state.tuning.playerRadius)) {
      position = candidateX;
    } else if (Math.abs(deltaX) > 1e-8) {
      blockedNormal = { x: -Math.sign(deltaX), z: 0 };
    }
    if (isPositionNavigable(state.map, [position[0], 0, candidateZ[2]], state.tuning.playerRadius)) {
      position = [position[0], 0, candidateZ[2]];
    } else if (Math.abs(deltaZ) > 1e-8) {
      blockedNormal = { x: 0, z: -Math.sign(deltaZ) };
    }
    const moved = distance2D(player.position, position) > 1e-6;
    next = {
      ...next,
      players: withPlayer(next.players, playerId, (current) => ({
        ...current,
        position,
        room: roomAt(state.map, position),
        moveBlocked: blockedNormal !== undefined,
      })),
    };
    if (blockedNormal !== undefined) {
      events.push({ type: "collision", tick: state.tick + 1, playerId, normal: blockedNormal });
      next = {
        ...next,
        stats: {
          ...next.stats,
          collisions: next.stats.collisions + 1,
          collisionTimes: [...next.stats.collisionTimes, next.elapsed],
        },
      };
    }
    if (moved && Math.floor(state.elapsed * 4) !== Math.floor((state.elapsed + dt) * 4)) {
      // Footstep sounds are handled by the audio renderer from movement state.
    }
  }
  if (input.scan) {
    const result = scan(next, playerId);
    events.push({ type: "scan", tick: state.tick + 1, playerId, result });
    const seen = new Set(result.objects.filter((object) => object.kind === "leak").map((object) => object.id));
    next = recordLeakDiscovery(next, seen, playerId, state.tick + 1, events);
    next = {
      ...next,
      players: withPlayer(next.players, playerId, (current) => ({
        ...current,
        scanPulse: next.tuning.scanDuration,
      })),
      stats: {
        ...next.stats,
        scans: next.stats.scans + 1,
        scanTimes: [...next.stats.scanTimes, next.elapsed],
      },
    };
  }
  if (input.holdInteract) {
    const target = chooseInteractionTarget(next, next.players.find((candidate) => candidate.id === playerId)!);
    if (target?.kind === "seal") {
      next = recordLeakDiscovery(next, new Set([target.id]), playerId, state.tick + 1, events);
      const required = next.tuning.sealDuration *
        (next.players.find((candidate) => candidate.id === playerId)!.upgrades.includes("comms") ? 0.5 : 1);
      const leaks = next.leaks.map((leak) => {
        if (leak.id !== target.id || leak.sealed) return leak;
        const sealProgress = Math.min(required, leak.sealProgress + dt);
        if (sealProgress >= required - 1e-8) {
          events.push({
            type: "leak-sealed",
            tick: state.tick + 1,
            playerId,
            leakId: leak.id,
            elapsed: next.elapsed,
            timeSinceOpen: leak.activeElapsed,
          });
          return { ...leak, sealProgress: required, sealed: true, active: false };
        }
        return { ...leak, sealProgress };
      });
      next = {
        ...next,
        leaks,
        players: withPlayer(next.players, playerId, (current) => ({
          ...current,
          interaction: { kind: "seal", targetId: target.id, progress: leaks.find((leak) => leak.id === target.id)!.sealProgress },
        })),
      };
    } else if (target?.kind === "upgrade") {
      const progress = (next.players.find((candidate) => candidate.id === playerId)!.interaction.targetId === target.id
        ? next.players.find((candidate) => candidate.id === playerId)!.interaction.progress
        : 0) + dt;
      const upgrades = next.upgrades.map((upgrade) => {
        if (upgrade.id !== target.id || upgrade.collected || progress < next.tuning.upgradeDuration) return upgrade;
        events.push({
          type: "upgrade-collected",
          tick: state.tick + 1,
          playerId,
          upgradeId: upgrade.id,
          upgrade: upgrade.kind,
        });
        return { ...upgrade, collected: true };
      });
      const collected = upgrades.find((upgrade) => upgrade.id === target.id)?.collected ?? false;
      const collectedUpgrade = upgrades.find((upgrade) => upgrade.id === target.id);
      next = {
        ...next,
        upgrades,
        players: withPlayer(next.players, playerId, (current) => ({
          ...current,
          upgrades: collected && collectedUpgrade !== undefined && !current.upgrades.includes(collectedUpgrade.kind)
            ? [...current.upgrades, collectedUpgrade.kind]
            : current.upgrades,
          scanRange: collected && collectedUpgrade?.kind === "bio" ? next.tuning.bioScanRange : current.scanRange,
          interaction: {
            kind: "upgrade",
            targetId: target.id,
            progress: collected ? next.tuning.upgradeDuration : progress,
          },
        })),
        stats: {
          ...next.stats,
          upgradesCollected: upgrades.filter((upgrade) => upgrade.collected).length,
        },
      };
    } else {
      next = {
        ...next,
        players: withPlayer(next.players, playerId, (current) => ({
          ...current,
          interaction: { kind: null, targetId: null, progress: current.interaction.progress },
        })),
      };
    }
  } else {
    next = {
      ...next,
      players: withPlayer(next.players, playerId, (current) => ({
        ...current,
        interaction: { kind: null, targetId: null, progress: current.interaction.progress },
      })),
    };
  }
  if (input.communicate) {
    const mode = player.communicatorMode === "inside" ? "outside" : "inside";
    const text = mode === "inside"
      ? "Communicator inside mode: station sounds are muted; Pip is clear."
      : "Communicator outside mode: station sounds are clear; Pip is muffled.";
    next = {
      ...next,
      players: withPlayer(next.players, playerId, (current) => ({
        ...current,
        communicatorMode: mode,
      })),
    };
    events.push({
      type: "communicator-toggled",
      tick: state.tick + 1,
      playerId,
      mode,
      text,
    });
  }
  if (input.status) {
    next = emitMessage(next, state.tick + 1, playerId, buildStatus(next), events, "status");
  }
  return next;
}

function runTick(state: GameState, inputs: Readonly<Record<string, PlayerInput>>, events: GameEvent[]): GameState {
  const dt = FIXED_DT;
  const nextTick = state.tick + 1;
  let next: GameState = {
    ...state,
    tick: nextTick,
    elapsed: state.elapsed + dt,
    phaseElapsed: state.phaseElapsed + dt,
    communicatorTimer: Math.max(0, state.communicatorTimer - dt),
    players: state.players.map((player) => ({
      ...player,
      scanPulse: Math.max(0, player.scanPulse - dt),
      moveBlocked: false,
    })),
  };
  for (const player of state.players) {
    next = applyPlayerInput(next, player.id, inputs[player.id] ?? {}, dt, events);
  }
  const sealedCount = next.leaks.filter((leak) => leak.sealed).length;
  if (sealedCount > next.stats.leaksSealed) {
    const justSealed = next.leaks
      .filter((leak) => leak.sealed)
      .slice(next.stats.leaksSealed)
      .length;
    next = {
      ...next,
      stats: {
        ...next.stats,
        leaksSealed: sealedCount,
        sealTimes: [...next.stats.sealTimes, ...Array.from({ length: justSealed }, () => next.elapsed)],
      },
    };
  }

  if (next.phase === "paused" || next.phase === "won" || next.phase === "lost") return next;
  if (next.phase === "prep" && next.phaseElapsed + 1e-9 >= next.tuning.prepDuration) {
    next = changePhase(next, "klaxon", events);
    next = { ...next, klaxonPlayed: true };
  } else if (next.phase === "klaxon" && next.phaseElapsed + 1e-9 >= next.tuning.klaxonDuration) {
    next = changePhase(next, "emergency", events);
    next = { ...next, emergencyElapsed: 0, nextPipAt: 15 };
  } else if (next.phase === "emergency") {
    const emergencyElapsed = next.emergencyElapsed + dt;
    const reactorUpgrade = next.players.some((player) => player.upgrades.includes("reactor"));
    const previousLeakById = new Map(next.leaks.map((leak) => [leak.id, leak]));
    const leaks = next.leaks.map((leak) => {
      const active = leak.active || (!leak.sealed && leak.spawnAt <= emergencyElapsed);
      if (!active || leak.sealed) return { ...leak, active };
      const activeElapsed = leak.activeElapsed + dt;
      return { ...leak, active, activeElapsed };
    });
    const integrityDrain = leaks.reduce((sum, leak) => {
      if (!leak.active || leak.sealed) return sum;
      const previous = previousLeakById.get(leak.id)!;
      const ramp = Math.min(1, previous.activeElapsed / next.tuning.leakDuration);
      const rate = leak.drainRate + (next.tuning.leakDrainMax - leak.drainRate) * ramp;
      return sum + rate * dt * (reactorUpgrade ? 0.8 : 1);
    }, 0);
    next = {
      ...next,
      emergencyElapsed,
      leaks,
      integrity: Math.max(0, next.integrity - integrityDrain),
    };
    if (integrityDrain > 0 && Math.floor(state.integrity) !== Math.floor(next.integrity)) {
      events.push({ type: "integrity", tick: nextTick, value: next.integrity });
    }
    if (next.emergencyElapsed >= next.nextPipAt) {
      const worst = [...leaks]
        .filter((leak) => leak.active && !leak.sealed)
        .sort((left, right) => urgency(right, next) - urgency(left, next))[0];
      const text = worst === undefined
        ? "PIP: All coolant leaks sealed."
        : `PIP: Priority coolant leak in ${describeRoom(worst.room)}.`;
      next = { ...next, communicatorText: text, communicatorTimer: 1.5, nextPipAt: next.nextPipAt + 15 };
      events.push({ type: "communication", tick: nextTick, playerId: "station", text });
    }
    if (next.integrity <= 0) {
      next = { ...next, phase: "lost", stats: { ...next.stats, finishedAt: next.elapsed } };
      events.push({ type: "phase-changed", tick: nextTick, phase: "lost" });
      events.push({ type: "loss", tick: nextTick, reason: "Station integrity reached zero." });
      return next;
    }
    if (next.leaks.length > 0 && next.leaks.every((leak) => leak.sealed)) {
      next = { ...next, phase: "won", stats: { ...next.stats, finishedAt: next.elapsed } };
      events.push({ type: "phase-changed", tick: nextTick, phase: "won" });
      events.push({ type: "win", tick: nextTick, reason: "All scheduled coolant leaks sealed." });
      return next;
    }
    if (next.emergencyElapsed >= next.tuning.emergencyDuration) {
      next = { ...next, phase: "won", stats: { ...next.stats, finishedAt: next.elapsed } };
      events.push({ type: "phase-changed", tick: nextTick, phase: "won" });
      events.push({ type: "win", tick: nextTick, reason: "Emergency ended with station integrity above zero." });
      return next;
    }
  } else if (next.phase === "practice") {
    next = {
      ...next,
      leaks: next.leaks.map((leak) =>
        leak.active && !leak.sealed
          ? { ...leak, activeElapsed: leak.activeElapsed + dt }
          : leak,
      ),
    };
    const leak = next.leaks[0];
    if (leak?.sealed) {
      next = { ...next, phase: "won", stats: { ...next.stats, finishedAt: next.elapsed } };
      events.push({ type: "phase-changed", tick: nextTick, phase: "won" });
      events.push({ type: "win", tick: nextTick, reason: "Practice leak sealed." });
    }
  }
  return next;
}

export interface StepResult {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
}

export function step(
  state: GameState,
  inputsByPlayerId: Readonly<Record<string, PlayerInput>>,
  dt: number,
  debug?: GameDebugControls,
): StepResult {
  if (!Number.isFinite(dt) || dt < 0) {
    throw new RangeError("dt must be a finite, nonnegative number");
  }
  const events: GameEvent[] = [];
  let next = applyDebug(state, debug, events);
  if (next.phase === "won" || next.phase === "lost") {
    return { state: next, events };
  }
  const pauseInput = Object.values(inputsByPlayerId).some((input) => input.pause);
  if (pauseInput) {
    if (next.phase === "paused") {
      next = { ...next, phase: next.phaseBeforePause ?? "prep", phaseBeforePause: undefined };
      events.push({ type: "phase-changed", tick: next.tick, phase: next.phase });
    } else {
      next = { ...next, phaseBeforePause: next.phase, phase: "paused" };
      events.push({ type: "phase-changed", tick: next.tick, phase: "paused" });
    }
    return { state: next, events };
  }
  if (next.phase === "paused") return { state: next, events };
  if (Object.values(inputsByPlayerId).some((input) => input.restart)) {
    const restarted = createGameState(next.seed, {
      mode: next.mode,
      playerCount: next.players.length as 1 | 2 | 3 | 4,
      tuning: next.tuning,
    });
    return { state: restarted, events: [] };
  }
  const scaledDt = dt * next.timeScale;
  let accumulator = next.accumulator + scaledDt;
  const maxTicks = Math.floor((dt * next.timeScale) / FIXED_DT) + 1;
  let tickCount = 0;
  while (accumulator + 1e-10 >= FIXED_DT && tickCount < maxTicks) {
    accumulator -= FIXED_DT;
    next = runTick(next, inputsByPlayerId, events);
    tickCount += 1;
    if (next.phase === "won" || next.phase === "lost") break;
  }
  next = { ...next, accumulator: Math.max(0, accumulator) };
  return { state: next, events };
}

export function serializeGameState(state: GameState): string {
  return JSON.stringify(state);
}

export function deserializeGameState(serialized: string): GameState {
  const parsed: unknown = JSON.parse(serialized);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("seed" in parsed) ||
    !("players" in parsed) ||
    !Array.isArray(parsed.players) ||
    !("leaks" in parsed) ||
    !Array.isArray(parsed.leaks) ||
    !("map" in parsed)
  ) {
    throw new TypeError("Serialized value is not a Station Blackout game state");
  }
  return parsed as GameState;
}

export function phaseSkip(state: GameState, phase: GamePhase): GameState {
  return { ...state, phase, phaseElapsed: 0, ...(phase === "emergency" ? { emergencyElapsed: 0 } : {}) };
}

