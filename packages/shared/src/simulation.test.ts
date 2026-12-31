import { describe, expect, it } from "vitest";
import {
  createGameState,
  findRoute,
  getAudioScene,
  isPositionNavigable,
  scan,
  serializeGameState,
  deserializeGameState,
  step,
  type GameState,
} from "./index.js";

describe("shared station simulation", () => {
  it("is deterministic for the same seed and serializes plain JSON state", () => {
    const first = createGameState(927);
    const second = createGameState(927);
    expect(serializeGameState(first)).toBe(serializeGameState(second));
    expect(first.players[0]?.position).toEqual([0, 0, 4]);
    expect(deserializeGameState(serializeGameState(first))).toEqual(first);
    let replayA = first;
    let replayB = second;
    for (let tick = 0; tick < 80; tick += 1) {
      const input = tick % 17 === 0
        ? { turnSteps: 1 as const }
        : tick % 9 === 0
          ? { scan: true }
          : { move: (tick % 2 === 0 ? 1 : -1) as 1 | -1 };
      replayA = step(replayA, { "player-1": input }, 1 / 20).state;
      replayB = step(replayB, { "player-1": input }, 1 / 20).state;
    }
    expect(serializeGameState(replayA)).toBe(serializeGameState(replayB));
  });

  it("advances through preparation and klaxon on the fixed 20Hz clock", () => {
    let state = createGameState(3);
    for (let index = 0; index < 900; index += 1) {
      state = step(state, {}, 1 / 20).state;
    }
    expect(state.phase).toBe("klaxon");
    for (let index = 0; index < 200; index += 1) {
      state = step(state, {}, 1 / 20).state;
    }
    expect(state.phase).toBe("emergency");
    state = step(state, {}, 1 / 20).state;
    expect(state.leaks[0]?.active).toBe(true);
  });

  it("ramps each leak from 0.3 to 1 integrity points per second and idle play loses", () => {
    let state = createGameState(11);
    state = { ...state, phase: "emergency", phaseElapsed: 0, emergencyElapsed: 0 };
    const before = state.integrity;
    state = step(state, {}, 1 / 20).state;
    expect(before - state.integrity).toBeCloseTo(0.3 / 20, 5);
    for (let index = 0; index < 2400 && state.phase === "emergency"; index += 1) {
      state = step(state, {}, 1 / 20).state;
    }
    expect(state.phase).toBe("lost");
    expect(state.integrity).toBe(0);
  });

  it("keeps future scheduled leaks in the win condition and preserves seal progress", () => {
    const game = createGameState(4);
    const leak = game.leaks[0]!;
    const position: readonly [number, number, number] = [
      leak.position[0] - 1,
      0,
      leak.position[2],
    ];
    let state: GameState = {
      ...game,
      phase: "emergency" as const,
      emergencyElapsed: 0,
      leaks: game.leaks.map((item, index) =>
        index === 0 ? { ...item, active: true, sealProgress: 0 } : item,
      ),
      players: game.players.map((player) =>
        player.id === "player-1"
          ? { ...player, position, heading: Math.atan2(leak.position[0] - position[0], -(leak.position[2] - position[2])) }
          : player,
      ),
    };
    state = step(state, { "player-1": { holdInteract: true } }, 1).state;
    expect(state.leaks[0]?.sealProgress).toBeGreaterThan(0);
    state = step(state, { "player-1": { holdInteract: false } }, 0.5).state;
    const saved = state.leaks[0]!.sealProgress;
    expect(saved).toBeGreaterThan(0);
    state = step(state, { "player-1": { holdInteract: true } }, 2).state;
    expect(state.leaks[0]?.sealed).toBe(true);
    expect(state.stats.leaksSealed).toBe(1);
    expect(state.phase).toBe("emergency");
  });

  it("scans only visible objects in the current room and scene emits leak routing", () => {
    let state = createGameState(23);
    const player = state.players[0]!;
    const leak = state.leaks[0]!;
    state = {
      ...state,
      phase: "emergency",
      leaks: state.leaks.map((item, index) => index === 0 ? { ...item, active: true } : item),
      players: state.players.map((item) => ({
        ...item,
        position: leak.position,
        room: item.room,
      })),
    };
    const scene = getAudioScene(state, player.id);
    expect(scene.leaks.map((item) => item.id)).toContain(leak.id);
    expect(scene.leaks[0]?.bearing).toEqual({ x: 0, z: 0 });
    const result = scan(state, player.id);
    expect(result.objects.filter((item) => item.kind === "leak").map((item) => item.id)).toContain(leak.id);
    expect(result.text).toContain("Coolant leak");
  });

  it("routes an occluded hiss through a doorway and aims at its apparent bearing", () => {
    const game = createGameState(42);
    const reactorLeak = game.leaks[0]!;
    const state: GameState = {
      ...game,
      phase: "emergency",
      leaks: game.leaks.map((leak, index) =>
        index === 0
          ? { ...leak, room: "reactor", position: [30, 0, 4], active: true }
          : { ...leak, active: false },
      ),
      players: game.players.map((player) => ({
        ...player,
        position: [0, 0, -4],
        room: "hub",
      })),
    };
    expect(findRoute(state.map, [0, 0, -4], [30, 0, 4], state.tuning.playerRadius)).toBeDefined();
    const scene = getAudioScene(state, game.players[0]!.id);
    const routed = scene.leaks.find((source) => source.id === reactorLeak.id);
    expect(routed?.occluded).toBe(true);
    expect("map" in scene).toBe(false);
    expect(scene.aim?.position).toEqual([6, 0, 0]);
    expect(scene.aim?.angleDegrees).toBeCloseTo(
      (Math.atan2(6, -4) * 180) / Math.PI,
      0,
    );
    expect(routed?.pathDistance).toBeGreaterThan(30);
  });

  it("does not scan a visible leak across a room boundary", () => {
    const game = createGameState(7);
    const state: GameState = {
      ...game,
      phase: "emergency",
      leaks: game.leaks.map((leak, index) =>
        index === 0
          ? { ...leak, room: "north-hall", position: [0, 0, -7], active: true }
          : { ...leak, active: false },
      ),
      players: game.players.map((player) => ({
        ...player,
        position: [0, 0, -5],
        room: "hub",
      })),
    };
    expect(scan(state, "player-1").objects.some((object) => object.kind === "leak")).toBe(false);
  });

  it("provides a directional prep beacon for collectible upgrades", () => {
    const state = createGameState(19);
    const scene = getAudioScene(state, "player-1");
    expect(scene.interactives.some((source) => source.kind === "upgrade")).toBe(true);
    expect(scene.aim).toBeDefined();
    expect(Number.isFinite(scene.aim?.angleDegrees)).toBe(true);
  });

  it("toggles the communicator tradeoff without changing outside-mode world audio", () => {
    let state = createGameState(29);
    const playerId = state.players[0]!.id;
    let scene = getAudioScene(state, playerId);
    expect(scene.communicatorMode).toBe("outside");
    expect(scene.worldMuffle).toBe(1);
    expect(scene.speechIntelligible).toBe(false);
    expect(scene.speechActive).toBe(false);

    const toggled = step(state, { [playerId]: { communicate: true } }, 1 / 20);
    state = toggled.state;
    scene = getAudioScene(state, playerId);
    expect(toggled.events.some((event) => event.type === "communicator-toggled" && event.mode === "inside")).toBe(true);
    expect(scene.communicatorMode).toBe("inside");
    expect(scene.worldMuffle).toBeLessThan(1);
    expect(scene.speechIntelligible).toBe(true);

    state = { ...state, communicatorText: "Pip: Reactor leak.", communicatorTimer: 1 };
    scene = getAudioScene(state, playerId);
    expect(scene.speechActive).toBe(true);
    expect(scene.speechText).toContain("Reactor");
    const switchedOut = step(state, { [playerId]: { communicate: true } }, 1 / 20).state;
    const outside = getAudioScene(switchedOut, playerId);
    expect(outside.speechActive).toBe(false);
    expect(outside.speechText).toBeUndefined();
    expect(outside.worldMuffle).toBe(1);
  });

  it("keeps all scheduled valves and upgrades reachable for 200 seeds", () => {
    for (let seed = 0; seed < 200; seed += 1) {
      const state = createGameState(seed);
      const start = state.players[0]!.position;
      expect(state.leaks).toHaveLength(4);
      expect(new Set(state.leaks.map((leak) => leak.room)).size).toBe(4);
      expect(state.forecastRooms).toContain(state.leaks[0]!.room);
      expect(state.forecastRooms).toHaveLength(2);
      for (const leak of state.leaks) {
        expect(isPositionNavigable(state.map, leak.position, state.tuning.playerRadius)).toBe(true);
        expect(findRoute(state.map, start, leak.position, state.tuning.playerRadius)).toBeDefined();
      }
      for (const upgrade of state.upgrades) {
        expect(isPositionNavigable(state.map, upgrade.position, state.tuning.playerRadius)).toBe(true);
        expect(findRoute(state.map, start, upgrade.position, state.tuning.playerRadius)).toBeDefined();
      }
    }
  });
});
