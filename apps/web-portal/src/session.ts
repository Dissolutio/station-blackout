import { createGameState, resetTuning, setTuning, step, type GameEvent, type GameState, type GameTuning, type PlayerInput } from "@station-blackout/shared";

export type SessionListener = (state: GameState, events: readonly GameEvent[]) => void;
export interface GameSession {
  readonly state: GameState;
  readonly playerId: string;
  readonly seed: number;
  readonly practice: boolean;
  readonly finished: boolean;
  input(input: Partial<PlayerInput>): void;
  subscribe(listener: SessionListener): () => void;
  start(): void;
  pause(): void;
  end(): void;
  setSpeed(speed: number): void;
  skipPhase(): void;
  updateTuning(tuning: Partial<GameTuning>): void;
  resetTuning(): void;
  exportRun(view?: "audio" | "sighted"): string;
  dispose(): void;
}

/** Owns the browser clock; all game rules and state transitions live in shared. */
export class LocalSession implements GameSession {
  state: GameState;
  readonly playerId: string;
  readonly seed: number;
  readonly practice: boolean;
  private controls: PlayerInput = { move: 0, turnSteps: 0, holdInteract: false };
  private listeners = new Set<SessionListener>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private speed = 1;
  private turn = 0;
  private ticks = 0;
  private ended = false;
  private actions: { tick: number; input: PlayerInput }[] = [];
  private tuningChanges: { tick: number; tuning: GameTuning }[] = [];
  private speedChanges: { tick: number; speed: number }[] = [{ tick: 0, speed: 1 }];
  private leakTimes: Record<string, { foundAt?: number; sealedAt?: number; timeToFind?: number; timeToSeal?: number }> = {};
  private upgradeTimes: Record<string, number> = {};

  constructor(seed: number, practice = false) {
    this.seed = seed;
    this.practice = practice;
    this.state = createGameState(seed, { mode: practice ? "practice" : "standard" });
    this.playerId = this.state.players[0].id;
    this.tuningChanges.push({ tick: 0, tuning: this.state.tuning });
  }

  input(input: Partial<PlayerInput>): void {
    this.controls = { ...this.controls, ...input };
  }

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.timer !== undefined || this.finished) return;
    this.timer = setInterval(() => this.tick(), 50 / this.speed);
  }

  pause(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.controls = { move: 0, turnSteps: 0, holdInteract: false };
    this.turn = 0;
  }

  setSpeed(speed: number): void {
    const running = this.timer !== undefined;
    this.pause();
    this.speed = Math.max(0.25, Math.min(8, speed));
    this.speedChanges.push({ tick: this.state.tick, speed: this.speed });
    if (running) this.start();
  }

  get finished(): boolean { return this.ended || this.state.phase === "won" || this.state.phase === "lost"; }

  end(): void { this.ended = true; this.pause(); }

  private tick(): void {
    const controls = { ...this.controls };
    // A held turn repeats at most once per 150 ms.
    if ((controls.turnSteps ?? 0) !== this.turn) {
      this.turn = controls.turnSteps ?? 0;
      this.ticks = 0;
    } else if (controls.turnSteps && ++this.ticks % 3 !== 0) {
      controls.turnSteps = 0;
    }
    const result = step(this.state, { [this.playerId]: controls }, 1 / 20);
    this.state = result.state;
    for (const event of result.events) {
      if (event.type === "leak-found") {
        const times = this.leakTimes[event.leakId] ?? {};
        times.foundAt ??= this.state.elapsed;
        times.timeToFind ??= event.timeSinceOpen;
        this.leakTimes[event.leakId] = times;
      } else if (event.type === "leak-sealed") {
        const times = this.leakTimes[event.leakId] ?? {};
        times.sealedAt ??= this.state.elapsed;
        times.timeToSeal ??= event.timeSinceOpen;
        this.leakTimes[event.leakId] = times;
      } else if (event.type === "upgrade-collected") {
        this.upgradeTimes[event.upgradeId] = this.state.elapsed;
      }
    }
    if (Object.values(controls).some(Boolean)) this.actions.push({ tick: this.state.tick, input: controls });
    this.controls = { ...this.controls, scan: false, communicate: false, status: false, pause: false, restart: false };
    for (const listener of this.listeners) listener(this.state, result.events);
    if (this.finished) this.pause();
  }

  skipPhase(): void {
    const phase = this.state.phase;
    for (let i = 0; i < 2500 && this.state.phase === phase && !this.finished; i++) this.tick();
  }

  updateTuning(tuning: Partial<GameTuning>): void {
    this.state = setTuning(this.state, tuning);
    this.tuningChanges.push({ tick: this.state.tick, tuning: this.state.tuning });
    for (const listener of this.listeners) listener(this.state, []);
  }

  resetTuning(): void {
    this.state = resetTuning(this.state);
    this.tuningChanges.push({ tick: this.state.tick, tuning: this.state.tuning });
    for (const listener of this.listeners) listener(this.state, []);
  }

  exportRun(view: "audio" | "sighted" = "audio"): string {
    return JSON.stringify({
      version: 1, seed: this.seed, practice: this.practice, view,
      result: this.ended ? "ended" : this.state.phase === "won" || this.state.phase === "lost" ? this.state.phase : "in-progress",
      actions: this.actions, tuningChanges: this.tuningChanges, speedChanges: this.speedChanges, stats: this.state.stats,
      upgrades: this.state.upgrades.map((upgrade) => ({ id: upgrade.id, kind: upgrade.kind, collected: upgrade.collected, collectedAt: this.upgradeTimes[upgrade.id] ?? null })),
      leaks: this.state.leaks.map((leak) => ({
        id: leak.id, spawnAt: leak.spawnAt, foundAt: this.leakTimes[leak.id]?.foundAt ?? null, sealedAt: this.leakTimes[leak.id]?.sealedAt ?? null,
        timeToFind: this.leakTimes[leak.id]?.timeToFind ?? null, timeToSeal: this.leakTimes[leak.id]?.timeToSeal ?? null, sealed: leak.sealed,
      })),
      finalState: this.state,
    }, null, 2);
  }

  dispose(): void { this.pause(); this.listeners.clear(); }
}
