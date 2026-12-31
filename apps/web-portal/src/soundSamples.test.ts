import { describe, expect, it, vi } from "vitest";
import { playSoundSample } from "./soundSamples";

describe("sound samples", () => {
  it("clears previous loops and provides leak, upgrade, aim, and room examples", () => {
    const engine = { update: vi.fn(), play: vi.fn() };
    playSoundSample(engine, "leak");
    expect(engine.update.mock.calls[0][0]).toMatchObject({ leaks: [] });
    expect(engine.update.mock.calls[1][0]).toMatchObject({ leaks: [{ id: "sample" }] });
    playSoundSample(engine, "upgrade");
    expect(engine.update.mock.calls[2][0]).toMatchObject({ leaks: [] });
    expect(engine.update.mock.calls[3][0]).toMatchObject({ interactives: [{ kind: "upgrade" }] });
    playSoundSample(engine, "aim");
    expect(engine.update.mock.calls[5][0]).toMatchObject({ aim: { angleDegrees: 0 } });
    playSoundSample(engine, "ambience-reactor");
    expect(engine.update.mock.calls[7][0]).toMatchObject({ room: "reactor" });
  });

  it("enables Pip for its example and plays one-shot cues", () => {
    const engine = { update: vi.fn(), play: vi.fn() };
    playSoundSample(engine, "pip");
    expect(engine.update).toHaveBeenLastCalledWith(expect.objectContaining({ communicatorMode: "inside", speechIntelligible: true }));
    expect(engine.play).toHaveBeenCalledWith("pip");
    playSoundSample(engine, "scan");
    expect(engine.play).toHaveBeenCalledWith("scan");
  });
});
