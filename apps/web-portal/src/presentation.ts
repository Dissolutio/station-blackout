import type { GameEvent, GameEventCollision, GameState, Vec3 } from "@station-blackout/shared";

export function shouldAnnounceEvent(state: GameState, event: GameEvent, playerId: string): boolean {
  return event.type !== "communication" || event.playerId !== "station"
    || state.players.find((player) => player.id === playerId)?.communicatorMode === "inside";
}

export function startMessage(state: GameState, strafe: boolean): string {
  const forecast = state.forecastRooms.map((id) => state.map.rooms.find((room) => room.id === id)?.label ?? id).join(" and ");
  if (state.mode === "practice") {
    return `Practice started. Find and seal the leak. Forecast bays: ${forecast}. W and S move; ${strafe ? "A and D strafe, and the left and right arrows turn" : "A and D or the left and right arrows turn"}. Space scans, hold E to interact, C toggles the communicator, T reports status, R repeats, and Escape pauses.`;
  }
  return `Preparation started. Collect upgrades before the emergency. Forecast bays: ${forecast}.`;
}

export function resultMessage(state: GameState): string {
  const outcome = state.phase === "won" ? "Station secured. You win." : state.phase === "lost" ? "Station integrity lost." : "Run ended.";
  const times = state.stats.findTimes;
  const average = times.length ? `${(times.reduce((sum, time) => sum + time, 0) / times.length).toFixed(1)} seconds` : "not available; no leaks found";
  return `${outcome} Integrity: ${Math.max(0, Math.ceil(state.integrity))} percent. Leaks sealed: ${state.stats.leaksSealed}. Average time to find: ${average}.`;
}

export function collisionPosition(state: GameState, event: GameEventCollision): Vec3 | undefined {
  const player = state.players.find((candidate) => candidate.id === event.playerId);
  if (!player) return undefined;
  return [player.position[0] - event.normal.x, player.position[1], player.position[2] - event.normal.z];
}
