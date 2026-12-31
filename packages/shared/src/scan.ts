import { areaAt, distance2D, hasLineOfSight, isPositionNavigable } from "./map.js";
import type { GameState, ScanResult, StationAreaId, Vec3 } from "./types.js";

const normalizeAngle = (angle: number): number => {
  let result = angle % (2 * Math.PI);
  if (result > Math.PI) result -= 2 * Math.PI;
  if (result < -Math.PI) result += 2 * Math.PI;
  return result;
};

function relativeDirection(angleDegrees: number): "ahead" | "right" | "behind" | "left" {
  const angle = normalizeAngle((angleDegrees * Math.PI) / 180);
  if (Math.abs(angle) <= Math.PI / 4) return "ahead";
  if (angle > 0 && angle < (3 * Math.PI) / 4) return "right";
  if (angle < 0 && angle > (-3 * Math.PI) / 4) return "left";
  return "behind";
}

function roomLabel(room: StationAreaId): string {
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

function nearestWall(state: GameState, player: GameState["players"][number]): ScanResult["nearestWall"] {
  let nearest: { distance: number; bearingDegrees: number } | undefined;
  for (let degrees = -180; degrees < 180; degrees += 5) {
    const angle = player.heading + (degrees * Math.PI) / 180;
    for (let distance = 0.1; distance <= 8; distance += 0.1) {
      const position: Vec3 = [
        player.position[0] + Math.sin(angle) * distance,
        0,
        player.position[2] - Math.cos(angle) * distance,
      ];
      const insideObstacle = state.map.obstacles.some(
        (obstacle) =>
          obstacle.blocksMovement &&
          position[0] >= obstacle.bounds.minX &&
          position[0] <= obstacle.bounds.maxX &&
          position[2] >= obstacle.bounds.minZ &&
          position[2] <= obstacle.bounds.maxZ,
      );
      if (!isPositionNavigable(state.map, position, state.tuning.playerRadius) || insideObstacle) {
        if (nearest === undefined || distance < nearest.distance) {
          nearest = { distance, bearingDegrees: degrees };
        }
        break;
      }
    }
  }
  return nearest === undefined
    ? undefined
    : { ...nearest, relativeDirection: relativeDirection(nearest.bearingDegrees) };
}

export function scan(state: GameState, playerId: string): ScanResult {
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (player === undefined) throw new Error(`Unknown player: ${playerId}`);
  const range = player.upgrades.includes("bio")
    ? state.tuning.bioScanRange
    : state.tuning.normalScanRange;
  const currentArea = areaAt(state.map, player.position);
  const objects: ScanResult["objects"][number][] = [];
  const addObject = (
    id: string,
    kind: ScanResult["objects"][number]["kind"],
    position: Vec3,
    label: string,
  ): void => {
    const distance = distance2D(player.position, position);
    if (distance > range || !hasLineOfSight(state.map, player.position, position)) return;
    const absolute = Math.atan2(
      position[0] - player.position[0],
      -(position[2] - player.position[2]),
    );
    const angleDegrees =
      (normalizeAngle(absolute - player.heading) * 180) / Math.PI;
    const area = areaAt(state.map, position) ?? player.room;
    objects.push({
      id,
      kind,
      position,
      room: area,
      distance,
      bearingDegrees: angleDegrees,
      relativeDirection: relativeDirection(angleDegrees),
      label,
    });
  };
  for (const leak of state.leaks) {
    if (leak.active && !leak.sealed && leak.room === currentArea) {
      addObject(leak.id, "leak", leak.position, `Coolant leak, ${roomLabel(leak.room)}`);
    }
  }
  for (const upgrade of state.upgrades) {
    if (!upgrade.collected) {
      addObject(upgrade.id, "upgrade", upgrade.position, `${upgrade.kind} suit upgrade`);
    }
  }
  for (const obstacle of state.map.obstacles) {
    addObject(
      obstacle.id,
      "obstacle",
      [
        (obstacle.bounds.minX + obstacle.bounds.maxX) / 2,
        0,
        (obstacle.bounds.minZ + obstacle.bounds.maxZ) / 2,
      ],
      obstacle.kind,
    );
  }
  for (const doorway of state.map.doorways) {
    addObject(doorway.id, "doorway", doorway.position, "doorway");
  }
  objects.sort((left, right) => left.distance - right.distance);
  const closest = objects[0];
  const text = closest === undefined
    ? `No objects detected within ${range} metres.`
    : `${closest.label}, ${closest.distance.toFixed(1)} metres ${closest.relativeDirection}.`;
  const wall = nearestWall(state, player);
  return {
    playerId,
    tick: state.tick,
    range,
    objects,
    ...(wall === undefined ? {} : { nearestWall: wall }),
    text,
  };
}
