import { describe, expect, it } from "vitest";
import { createGameState } from "@station-blackout/shared";
import { collisionPosition, resultMessage, shouldAnnounceEvent, startMessage } from "./presentation";

describe("game announcements", () => {
  it("announces the actual forecast and practice controls", () => {
    const state = createGameState(42, { mode: "practice" });
    const text = startMessage(state, true);
    for (const id of state.forecastRooms) {
      expect(text).toContain(state.map.rooms.find((room) => room.id === id)!.label);
    }
    expect(text).toContain("A and D strafe");
    expect(text).toContain("Space scans, hold E");
  });

  it("summarizes outcomes and handles missing find times", () => {
    const state = createGameState(42);
    expect(resultMessage(state)).toContain("Average time to find: not available");
    const ended = { ...state, phase: "won" as const, integrity: 42, stats: { ...state.stats, leaksSealed: 2, findTimes: [2, 8] } };
    expect(resultMessage(ended)).toContain("Integrity: 42 percent. Leaks sealed: 2. Average time to find: 5.0 seconds.");
  });

  it("places a bump in the direction opposite the collision normal", () => {
    const state = createGameState(42);
    const player = state.players[0]!;
    const position = collisionPosition(state, { type: "collision", tick: 1, playerId: player.id, normal: { x: -1, z: 0 } });
    expect(position).toEqual([player.position[0] + 1, player.position[1], player.position[2]]);
    expect(collisionPosition(state, { type: "collision", tick: 1, playerId: "missing", normal: { x: 0, z: 1 } })).toBeUndefined();
  });

  it("only announces station speech when the communicator is inside", () => {
    const state = createGameState(42);
    const player = state.players[0]!;
    const pip = { type: "communication" as const, tick: 1, playerId: "station", text: "Pip" };
    expect(shouldAnnounceEvent(state, pip, player.id)).toBe(false);
    const inside = { ...state, players: [{ ...player, communicatorMode: "inside" as const }] };
    expect(shouldAnnounceEvent(inside, pip, player.id)).toBe(true);
    expect(shouldAnnounceEvent(state, { type: "status", tick: 1, playerId: player.id, text: "Status" }, player.id)).toBe(true);
  });
});
