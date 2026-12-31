import { describe, expect, it } from "vitest";
import {
  createGameState,
  getAudioScene,
  step,
  type AudioScene,
  type CollisionEvent,
  type PlayerInput,
} from "./index";

type Hearing = {
  leaks: readonly Pick<AudioScene["leaks"][number], "id" | "bearing" | "pathDistance" | "occluded">[];
  aim?: Pick<NonNullable<AudioScene["aim"]>, "angleDegrees">;
  heading: number;
};

function angleDifference(target: number, heading: number): number {
  return Math.atan2(Math.sin(target - heading), Math.cos(target - heading));
}

class AudioBot {
  private avoidHeading = 0;
  private avoiding = 0;
  private collisions = 0;
  private targetId?: string;
  private lastBearing?: number;
  private wasHolding = false;

  decide(scene: Hearing, collision?: CollisionEvent): PlayerInput {
    const target = scene.leaks.find((leak) => leak.id === this.targetId)
      ?? [...scene.leaks].sort((a, b) => a.pathDistance - b.pathDistance)[0];
    this.targetId = target?.id;
    if (!target) {
      if (this.wasHolding) this.lastBearing = undefined;
      this.wasHolding = false;
      if (this.lastBearing === undefined) return {};
      if (collision) {
        const normal = Math.atan2(collision.normal.x, -collision.normal.z);
        this.lastBearing = normal + (this.collisions++ % 2 ? -1 : 1) * Math.PI / 4;
      }
      const delta = angleDifference(this.lastBearing, scene.heading);
      return Math.abs(delta) > Math.PI / 24 + 1e-8
        ? { turnSteps: delta > 0 ? 1 : -1 }
        : { move: 1 };
    }

    const bearing = Math.atan2(target.bearing.x, -target.bearing.z);
    this.lastBearing = bearing;
    this.wasHolding = false;
    if (collision) {
      // Follow the surface tangent which best agrees with the heard bearing.
      // Alternate sides if we repeatedly bump into an obstacle.
      const normal = Math.atan2(collision.normal.x, -collision.normal.z);
      const left = normal + Math.PI / 3;
      const right = normal - Math.PI / 3;
      const towardLeft = Math.abs(angleDifference(bearing, left))
        < Math.abs(angleDifference(bearing, right));
      const useLeft = this.collisions++ % 4 < 2 ? towardLeft : !towardLeft;
      this.avoidHeading = useLeft ? left : right;
      this.avoiding = 3;
    }

    if (scene.aim && !target.occluded && target.pathDistance <= 1.5) {
      const angle = scene.aim.angleDegrees * Math.PI / 180;
      if (Math.abs(angle) > Math.PI / 24) {
        return { turnSteps: angle > 0 ? 1 : -1 };
      }
      this.avoiding = 0;
      this.wasHolding = true;
      return { holdInteract: true };
    }

    const desired = this.avoiding > 0 ? this.avoidHeading : bearing;
    const delta = angleDifference(desired, scene.heading);
    if (Math.abs(delta) > Math.PI / 24 + 1e-8) {
      return { turnSteps: delta > 0 ? 1 : -1 };
    }
    if (this.avoiding > 0) this.avoiding--;
    return { move: 1 };
  }
}

describe("audio-only bot", () => {
  it("wins at least 90 of 100 standard seeded games by finding and sealing leaks", () => {
    let wins = 0;
    let sealed = 0;
    let collisions = 0;
    const failures: string[] = [];

    for (let seed = 0; seed < 100; seed++) {
      let state = createGameState(seed);
      const playerId = state.players[0]!.id;
      const bot = new AudioBot();
      let collision: CollisionEvent | undefined;

      // The harness checks the outcome; the bot receives only hearing,
      // heading, and collision events, never state, coordinates, or the map.
      for (let elapsed = 0; elapsed < 180 && state.phase !== "won" && state.phase !== "lost";) {
        const scene = getAudioScene(state, playerId);
        const input = bot.decide({
          leaks: scene.leaks.map(({ id, bearing, pathDistance, occluded }) => ({
            id, bearing, pathDistance, occluded,
          })),
          aim: scene.aim && { angleDegrees: scene.aim.angleDegrees },
          heading: Math.atan2(scene.listener.forward[0], -scene.listener.forward[2]),
        }, collision);
        // Turning is a one-shot 15-degree input; other controls can be held
        // between auditory observations while physics continues at 20 Hz.
        const dt = input.turnSteps ? 0.05
          : input.move && scene.leaks.some((leak) => leak.pathDistance < 4) ? 0.1 : 0.5;
        const result = step(state, { [playerId]: input }, dt);
        elapsed += dt;
        state = result.state;
        collision = result.events.find(
          (event): event is CollisionEvent => event.type === "collision" && event.playerId === playerId,
        );
        if (collision) collisions++;
      }
      sealed += state.stats.leaksSealed;
      if (state.phase === "won") wins++;
      else failures.push(`${seed}:${state.phase}/${state.stats.leaksSealed} sealed`);
    }

    console.info(`Audio bot: ${wins}/100 wins, ${sealed} leaks sealed, ${collisions} collision observations`);
    expect(wins, `failures: ${failures.join(", ")}`).toBeGreaterThanOrEqual(90);
    expect(sealed).toBeGreaterThanOrEqual(200);
    expect(collisions).toBeGreaterThan(0);
  }, 120_000);
});
