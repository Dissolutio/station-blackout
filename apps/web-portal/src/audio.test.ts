import { afterEach, describe, expect, it, vi } from "vitest";
import { AUDIO_TUNING, TUNING } from "@station-blackout/shared";
import { AudioEngine, type AudioScene } from "./audio";

class MockParam {
  value = 0;
  scheduled: { value: number; time: number | undefined }[] = [];
  setTargetAtTime(value: number) { this.value = value; }
  setValueAtTime(value: number, time?: number) { this.value = value; this.scheduled.push({ value, time }); }
  exponentialRampToValueAtTime(value: number) { this.value = value; }
  cancelScheduledValues() {}
}

class MockNode {
  stoppedAt: (number | undefined)[] = [];
  gain = new MockParam();
  frequency = new MockParam();
  Q = new MockParam();
  positionX = new MockParam();
  positionY = new MockParam();
  positionZ = new MockParam();
  threshold = new MockParam();
  knee = new MockParam();
  ratio = new MockParam();
  attack = new MockParam();
  release = new MockParam();
  connect<T>(target: T): T { return target; }
  disconnect() {}
  start() {}
  stop(time?: number) { this.stoppedAt.push(time); }
}

class MockAudioContext {
  static oscillators: MockNode[] = [];
  static gains: MockNode[] = [];
  static filters: MockNode[] = [];
  static panners: MockNode[] = [];
  state = "running";
  currentTime = 0;
  sampleRate = 100;
  destination = new MockNode();
  listener = {
    positionX: new MockParam(), positionY: new MockParam(), positionZ: new MockParam(),
    forwardX: new MockParam(), forwardY: new MockParam(), forwardZ: new MockParam(),
    upX: new MockParam(), upY: new MockParam(), upZ: new MockParam(),
  };
  createGain() { const node = new MockNode(); MockAudioContext.gains.push(node); return node; }
  createDynamicsCompressor() { return new MockNode(); }
  createBiquadFilter() { const node = new MockNode(); MockAudioContext.filters.push(node); return node; }
  createPanner() { const node = new MockNode(); MockAudioContext.panners.push(node); return node; }
  createOscillator() {
    const oscillator = new MockNode();
    MockAudioContext.oscillators.push(oscillator);
    return oscillator;
  }
  createBuffer(_channels: number, length: number) { return { getChannelData: () => new Float32Array(length) }; }
  close() { this.state = "closed"; return Promise.resolve(); }
}

afterEach(() => {
  vi.unstubAllGlobals();
  MockAudioContext.oscillators = [];
  MockAudioContext.gains = [];
  MockAudioContext.filters = [];
  MockAudioContext.panners = [];
});

describe("station audio lifecycle", () => {
  const scene: AudioScene = { listener: { position: [0, 0, 0], forward: [0, 0, -1] }, room: "hub", leaks: [], ambienceSources: [] };
  const alarms = () => MockAudioContext.oscillators.filter((node) => node.frequency.value === AUDIO_TUNING.alarmFrequency);

  it("sustains one klaxon for the phase and recreates it after stop and resume", async () => {
    vi.stubGlobal("AudioContext", MockAudioContext);
    const engine = new AudioEngine();
    engine.update(scene);
    await engine.start();
    engine.update({ ...scene, klaxonActive: true });
    expect(alarms()).toHaveLength(1);
    expect(alarms()[0].stoppedAt).toHaveLength(0);
    engine.update({ ...scene, klaxonActive: true });
    expect(alarms()).toHaveLength(1);
    engine.update({ ...scene, klaxonActive: false });
    expect(alarms()[0].stoppedAt).toEqual([AUDIO_TUNING.retireDelay]);
    engine.update({ ...scene, klaxonActive: true });
    expect(alarms()).toHaveLength(2);
    engine.stop();
    expect(alarms()[1].stoppedAt).toEqual([AUDIO_TUNING.retireDelay]);
    await engine.start();
    expect(alarms()).toHaveLength(3);
    engine.dispose();
  });

  it("holds the standalone klaxon for the complete warning duration", async () => {
    vi.stubGlobal("AudioContext", MockAudioContext);
    const engine = new AudioEngine();
    engine.update(scene);
    await engine.start();
    engine.play("klaxon");
    expect(alarms()[0].stoppedAt[0]).toBeCloseTo(TUNING.klaxonDuration + AUDIO_TUNING.endDelay);
    expect(MockAudioContext.gains.some((node) => node.gain.scheduled.some(({ value, time }) =>
      value === 1 && time === TUNING.klaxonDuration - AUDIO_TUNING.attack))).toBe(true);
    engine.dispose();
  });

  it("renders audible routed ambience and retires voices on room transition", async () => {
    vi.stubGlobal("AudioContext", MockAudioContext);
    const engine = new AudioEngine();
    engine.update({ ...scene, ambienceGain: 0.6, ambienceSources: [
      { id: "local", room: "hub", apparentPosition: [0, 0, 0], pathDistance: 0, occluded: false, gain: 1 },
      { id: "adjacent", room: "hydroponics", apparentPosition: [0, 0, -6], pathDistance: 6, occluded: true, gain: 0.2 },
    ] });
    await engine.start();
    const frequencies = MockAudioContext.oscillators.map((node) => node.frequency.value);
    expect(frequencies).toContain(AUDIO_TUNING.ambienceFrequencies[0] * 3);
    expect(frequencies).toContain(AUDIO_TUNING.ambienceFrequencies[1] * 3);
    expect(frequencies.every((frequency) => frequency > 150)).toBe(true);
    expect(MockAudioContext.panners.some((node) => node.positionZ.value === -6)).toBe(true);
    expect(MockAudioContext.filters.some((node) => node.frequency.value === AUDIO_TUNING.wallCutoff)).toBe(true);
    const localGain = AUDIO_TUNING.ambienceLevel * AUDIO_TUNING.ambience * 0.6;
    expect(MockAudioContext.gains.some((node) => Math.abs(node.gain.value - localGain) < 1e-9)).toBe(true);
    const adjacentGain = localGain * 0.2 * AUDIO_TUNING.wallGainFactor /
      (1 + AUDIO_TUNING.distanceFalloff * Math.max(0, 6 - AUDIO_TUNING.fullGainDistance));
    expect(MockAudioContext.gains.some((node) => Math.abs(node.gain.value - adjacentGain) < 1e-9)).toBe(true);
    const original = [...MockAudioContext.oscillators];
    engine.update({ ...scene, room: "reactor", ambienceSources: [
      { id: "reactor", room: "reactor", apparentPosition: [2, 0, 0], pathDistance: 2, occluded: false, gain: 1 },
    ] });
    expect(original.every((node) => node.stoppedAt.length === 1)).toBe(true);
    expect(MockAudioContext.oscillators.some((node) => node.frequency.value === AUDIO_TUNING.ambienceFrequencies[2] * 3)).toBe(true);
    engine.dispose();
  });
});

describe("aim audio", () => {
  it("uses separate entry and exit angles to avoid repeating ticks near the boundary", async () => {
    vi.stubGlobal("AudioContext", MockAudioContext);
    const engine = new AudioEngine();
    await engine.start();
    const scene: AudioScene = { listener: { position: [0, 0, 0], forward: [0, 0, -1] }, room: "hub", leaks: [] };
    const ticks = () => MockAudioContext.oscillators.filter((oscillator) => oscillator.frequency.value === AUDIO_TUNING.aimFrequency).length;
    for (const [angle, expected] of [[11, 0], [10, 1], [12, 1], [15, 1], [15.1, 1], [10, 2]] as const) {
      engine.update({ ...scene, aim: { angleDegrees: angle, position: [0, 0, -1] } });
      expect(ticks()).toBe(expected);
    }
    engine.dispose();
  });

  it("suppresses Pip outside while keeping the scan sound available", async () => {
    vi.stubGlobal("AudioContext", MockAudioContext);
    const engine = new AudioEngine();
    const scene: AudioScene = { listener: { position: [0, 0, 0], forward: [0, 0, -1] }, room: "hub", leaks: [], communicatorMode: "outside", speechIntelligible: false };
    engine.update(scene);
    await engine.start();
    const count = MockAudioContext.oscillators.length;
    engine.play("pip");
    expect(MockAudioContext.oscillators).toHaveLength(count);
    engine.play("scan");
    expect(MockAudioContext.oscillators).toHaveLength(count + 1);
    engine.update({ ...scene, communicatorMode: "inside", speechIntelligible: true });
    engine.play("pip");
    expect(MockAudioContext.oscillators).toHaveLength(count + 2);
    engine.dispose();
  });
});
