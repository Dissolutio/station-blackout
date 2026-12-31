import { afterEach, describe, expect, it, vi } from "vitest";
import { AUDIO_TUNING } from "@station-blackout/shared";
import { AudioEngine, type AudioScene } from "./audio";

class MockParam {
  value = 0;
  setTargetAtTime(value: number) { this.value = value; }
  setValueAtTime(value: number) { this.value = value; }
  exponentialRampToValueAtTime(value: number) { this.value = value; }
  cancelScheduledValues() {}
}

class MockNode {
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
  stop() {}
}

class MockAudioContext {
  static oscillators: MockNode[] = [];
  state = "running";
  currentTime = 0;
  sampleRate = 100;
  destination = new MockNode();
  listener = {
    positionX: new MockParam(), positionY: new MockParam(), positionZ: new MockParam(),
    forwardX: new MockParam(), forwardY: new MockParam(), forwardZ: new MockParam(),
    upX: new MockParam(), upY: new MockParam(), upZ: new MockParam(),
  };
  createGain() { return new MockNode(); }
  createDynamicsCompressor() { return new MockNode(); }
  createBiquadFilter() { return new MockNode(); }
  createPanner() { return new MockNode(); }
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
