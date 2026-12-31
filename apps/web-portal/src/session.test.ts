import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalSession } from "./session";

afterEach(() => vi.useRealTimers());

describe("LocalSession", () => {
  it("advances on a 20 Hz clock and stops while paused", () => {
    vi.useFakeTimers();
    const session = new LocalSession(12, true);
    const listener = vi.fn();
    const unsubscribe = session.subscribe(listener);
    session.start();
    vi.advanceTimersByTime(500);
    expect(session.state.tick).toBe(10);
    expect(listener).toHaveBeenCalledTimes(10);
    session.pause();
    vi.advanceTimersByTime(500);
    expect(session.state.tick).toBe(10);
    unsubscribe();
    session.dispose();
  });

  it("sends a scan once and exports a reproducible action log", () => {
    vi.useFakeTimers();
    const session = new LocalSession(42, true);
    session.input({ scan: true });
    session.start();
    vi.advanceTimersByTime(200);
    session.pause();
    expect(session.state.stats.scans).toBe(1);
    const run = JSON.parse(session.exportRun("sighted")) as { seed: number; view: string; result: string; tuningChanges: unknown[]; upgrades: unknown[]; leaks: unknown[]; actions: { input: { scan?: boolean } }[] };
    expect(run.seed).toBe(42);
    expect(run.view).toBe("sighted");
    expect(run.result).toBe("in-progress");
    expect(run.tuningChanges).toHaveLength(1);
    expect(run.upgrades).toBeInstanceOf(Array);
    expect(run.leaks).toBeInstanceOf(Array);
    expect(run.actions.filter((action) => action.input.scan)).toHaveLength(1);
    session.dispose();
  });

  it("exports find and seal durations from opening separately from run timestamps", () => {
    vi.useFakeTimers();
    const session = new LocalSession(42, true);
    const leak = session.state.leaks[0]!;
    session.state = {
      ...session.state,
      elapsed: 100,
      leaks: [{ ...leak, position: [0, 0, 3], room: "hub", active: true, activeElapsed: 10 }],
    };
    const readLeak = () => (JSON.parse(session.exportRun()) as { leaks: { foundAt: number | null; sealedAt: number | null; timeToFind: number | null; timeToSeal: number | null }[] }).leaks[0]!;
    expect(readLeak()).toMatchObject({ foundAt: null, sealedAt: null, timeToFind: null, timeToSeal: null });
    session.input({ holdInteract: true });
    session.start();
    vi.advanceTimersByTime(50);
    expect(readLeak().foundAt).toBeCloseTo(100.05);
    expect(readLeak().timeToFind).toBeCloseTo(10);
    vi.advanceTimersByTime(3000);
    const result = readLeak();
    expect(result.sealedAt).toBeCloseTo(103);
    expect(result.timeToSeal).not.toBeNull();
    expect(result.timeToSeal!).toBeGreaterThan(result.timeToFind!);
    expect(result.timeToSeal! - result.timeToFind!).toBeCloseTo(result.sealedAt! - result.foundAt!, 1);
    session.dispose();
  });
});
