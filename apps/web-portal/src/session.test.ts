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
});
