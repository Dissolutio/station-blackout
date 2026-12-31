import { AUDIO_TUNING as T, TUNING as GAME_TUNING } from "@station-blackout/shared";

/** Web Audio coordinates, in metres, as [x, y, z]. */
export type AudioVector = readonly [number, number, number];
export type AudioRoom = "hub" | "hydroponics" | "reactor" | "bio-lab" | "comms";
export type AudioEffect = "footstep" | "bump" | "doorway" | "cardinal" | "klaxon" | "pip" | "scan" | "success";

/** Routing, occlusion and distance are supplied by the simulation, not inferred here. */
export interface AudioLeak {
  id: string;
  apparentPosition: AudioVector;
  pathDistance: number;
  occluded: boolean;
  urgency: number;
  sealProgress: number;
}

export interface AudioInteractive {
  id: string;
  kind: "leak" | "upgrade";
  apparentPosition: AudioVector;
  pathDistance: number;
  occluded: boolean;
}

export interface AudioAmbienceSource {
  id: string;
  room: AudioRoom;
  apparentPosition: AudioVector;
  pathDistance: number;
  occluded: boolean;
  gain: number;
}

export interface AudioScene {
  listener: { position: AudioVector; forward: AudioVector; up?: AudioVector };
  leaks: readonly AudioLeak[];
  interactives?: readonly AudioInteractive[];
  ambienceSources?: readonly AudioAmbienceSource[];
  ambienceGain?: number;
  klaxonActive?: boolean;
  room: AudioRoom;
  /** Signed angle to the selected interactive's apparent position, in degrees. */
  aim?: { angleDegrees: number; position: AudioVector };
  speechActive?: boolean;
  communicatorMode?: "inside" | "outside";
  worldMuffle?: number;
  speechIntelligible?: boolean;
  speechText?: string;
}

export type AudioVolumes = Partial<Record<"master" | "leaks" | "ambience" | "movement" | "comms", number>>;

interface Voice {
  nodes: AudioNode[];
  generators: AudioScheduledSourceNode[];
  envelope: GainNode;
  gain: GainNode;
  rearFilter: BiquadFilterNode;
  wallFilter: BiquadFilterNode;
  panner: PannerNode;
  pulse?: OscillatorNode;
  pitch?: OscillatorNode;
  ended: boolean;
}

const clamp = (n: number | undefined, fallback = 1): number =>
  Number.isFinite(n) ? Math.min(1, Math.max(0, n as number)) : fallback;
const smooth = (param: AudioParam, value: number, time: number): void => {
  param.setTargetAtTime(value, time, T.smoothing);
};

/**
 * Asset-free renderer. Call start() from a user gesture, update() on scene
 * changes, and dispose() when finished. stop() permits a later restart.
 */
export class AudioEngine {
  private context?: AudioContext;
  private output?: GainNode;
  private limiter?: DynamicsCompressorNode;
  private noise?: AudioBuffer;
  private scene: AudioScene = {
    listener: { position: [0, 0, 0], forward: [0, 0, -1] },
    leaks: [],
    room: "hub",
  };
  private volumes: Required<AudioVolumes> = {
    master: T.master, leaks: T.leaks, ambience: T.ambience, movement: T.movement, comms: T.comms,
  };
  private leaks = new Map<string, Voice>();
  private upgrades = new Map<string, Voice>();
  private ambientSources = new Map<string, Voice>();
  private effects = new Map<Voice, {
    position: AudioVector; category: "movement" | "comms"; gain: number; world: boolean; pip: boolean;
  }>();
  private ambience?: { oscillator: OscillatorNode; gain: GainNode };
  private warning?: Voice;
  private aimed = false;
  private running = false;
  private disposed = false;
  private generation = 0;

  async start(): Promise<void> {
    if (this.disposed) throw new Error("AudioEngine has been disposed");
    const generation = this.generation;
    if (!this.context) this.initialize();
    const context = this.context!;
    if (context.state !== "running") await context.resume();
    if (this.disposed || generation !== this.generation) return;
    this.running = true;
    this.render();
  }

  /** Replaces the scene; leak IDs must remain unique and stable across updates. */
  update(scene: AudioScene): void {
    if (this.disposed) return;
    this.scene = scene;
    if (this.running) this.render();
  }

  setVolumes(volumes: AudioVolumes): void {
    if (this.disposed) return;
    for (const key of Object.keys(this.volumes) as (keyof AudioVolumes)[]) {
      if (volumes[key] !== undefined) this.volumes[key] = clamp(volumes[key]);
    }
    if (this.context && this.output) smooth(this.output.gain, this.volumes.master, this.context.currentTime);
    if (this.running) this.render(false);
  }

  /** Play a directional effect; omitted position means the listener's position. */
  play(sound: AudioEffect, position = this.scene.listener.position, options: { gain?: number } = {}): void {
    if (!this.running || !this.context) return;
    if (sound === "pip" && !this.pipIntelligible()) return;
    const movement = sound === "footstep" || sound === "bump" || sound === "doorway";
    const category = movement ? "movement" : "comms";
    const world = movement || sound === "klaxon";
    const voice = this.createVoice();
    const gain = clamp(options.gain);
    this.effects.set(voice, { position, category, gain, world, pip: sound === "pip" });
    const now = this.context.currentTime;
    let duration: number;
    switch (sound) {
      case "footstep":
        this.tone(voice, T.footstepFrequency, T.footstepLevels[0]);
        this.addNoise(voice, T.footstepLevels[1], 0, T.footstepNoiseCutoff);
        duration = T.footstepDuration;
        break;
      case "bump":
        this.tone(voice, T.impactFrequency, T.impactLevels[0], "triangle");
        this.addNoise(voice, T.impactLevels[1], 0, T.impactNoiseCutoff);
        duration = T.bumpDuration;
        break;
      case "doorway": this.tone(voice, T.doorwayFrequency, T.movementEffectLevel); duration = T.doorwayDuration; break;
      case "cardinal": this.tone(voice, T.cardinalFrequency, T.commsEffectLevel); duration = T.cardinalDuration; break;
      case "pip": this.tone(voice, T.pipFrequency, T.commsEffectLevel); duration = T.pipDuration; break;
      case "scan": this.tone(voice, T.scanFrequency, T.effectToneLevel); duration = T.scanDuration; break;
      case "success":
        this.tone(voice, T.successFrequencies[0], T.commsEffectLevel);
        this.tone(voice, T.successFrequencies[1], T.commsEffectLevel);
        duration = T.successDuration;
        break;
      case "klaxon": {
        const tone = this.tone(voice, T.alarmFrequency, T.signalLevel, "triangle");
        const lfo = this.oscillator(voice, T.signalModRate);
        const depth = this.context.createGain();
        depth.gain.value = T.signalModDepth;
        lfo.connect(depth).connect(tone.frequency);
        voice.nodes.push(depth);
        duration = GAME_TUNING.klaxonDuration;
        break;
      }
    }
    this.spatialize(voice, position, 0, false, gain * this.volumes[category] * (world ? this.worldMuffle() : 1));
    voice.envelope.gain.setValueAtTime(T.envelopeFloor, now);
    voice.envelope.gain.exponentialRampToValueAtTime(1, now + Math.min(T.attack, duration / 2));
    if (sound === "klaxon") voice.envelope.gain.setValueAtTime(1, now + duration - T.attack);
    voice.envelope.gain.exponentialRampToValueAtTime(T.envelopeFloor, now + duration);
    this.scheduleEnd(voice, now + duration + T.endDelay);
  }

  stop(): void {
    this.generation++;
    this.running = false;
    this.aimed = false;
    const now = this.context?.currentTime ?? 0;
    for (const voice of this.leaks.values()) this.retire(voice, now);
    for (const voice of this.upgrades.values()) this.retire(voice, now);
    for (const voice of this.ambientSources.values()) this.retire(voice, now);
    for (const voice of this.effects.keys()) this.retire(voice, now);
    if (this.warning) this.retire(this.warning, now);
    this.leaks.clear();
    this.upgrades.clear();
    this.ambientSources.clear();
    this.effects.clear();
    this.warning = undefined;
    if (this.ambience) {
      this.ambience.oscillator.stop();
      this.ambience.oscillator.disconnect();
      this.ambience.gain.disconnect();
      this.ambience = undefined;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    if (this.context && this.context.state !== "closed") void this.context.close();
    this.output?.disconnect();
    this.limiter?.disconnect();
    this.noise = undefined;
  }

  private initialize(): void {
    const context = new AudioContext();
    this.context = context;
    this.output = context.createGain();
    this.output.gain.value = this.volumes.master;
    this.limiter = context.createDynamicsCompressor();
    this.limiter.threshold.value = T.limiterThreshold;
    this.limiter.knee.value = T.limiterKnee;
    this.limiter.ratio.value = T.limiterRatio;
    this.limiter.attack.value = T.limiterAttack;
    this.limiter.release.value = T.limiterRelease;
    this.output.connect(this.limiter).connect(context.destination);
    this.noise = context.createBuffer(1, context.sampleRate * T.noiseSeconds, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    let seed = 0x6d2b79f5;
    for (let i = 0; i < samples.length; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      samples[i] = (seed >>> 0) / 0x80000000 - 1;
    }
  }

  private render(processAim = true): void {
    const context = this.context!;
    const now = context.currentTime;
    const listener = this.scene.listener;
    const up = listener.up ?? [0, 1, 0];
    const webListener = context.listener;
    if (webListener.positionX) {
      smooth(webListener.positionX, listener.position[0], now);
      smooth(webListener.positionY, listener.position[1], now);
      smooth(webListener.positionZ, listener.position[2], now);
      smooth(webListener.forwardX, listener.forward[0], now);
      smooth(webListener.forwardY, listener.forward[1], now);
      smooth(webListener.forwardZ, listener.forward[2], now);
      smooth(webListener.upX, up[0], now);
      smooth(webListener.upY, up[1], now);
      smooth(webListener.upZ, up[2], now);
    } else {
      webListener.setPosition(...listener.position);
      webListener.setOrientation(...listener.forward, up[0], up[1], up[2]);
    }
    const seen = new Set<string>();
    for (const leak of this.scene.leaks) {
      if (seen.has(leak.id)) continue;
      seen.add(leak.id);
      let voice = this.leaks.get(leak.id);
      if (!voice) {
        voice = this.createVoice();
        const pulseGain = context.createGain();
        pulseGain.gain.value = 1 - T.leakPulseDepth;
        pulseGain.connect(voice.envelope);
        voice.nodes.push(pulseGain);
        this.addNoise(voice, T.leakNoiseLevel, T.hissHighpass, T.hissLowpass, pulseGain);
        voice.pitch = this.tone(voice, T.leakToneFrequency, T.leakToneLevel, "sine", pulseGain);
        voice.pulse = this.oscillator(voice, T.leakPulseMinHz);
        const pulseDepth = context.createGain();
        pulseDepth.gain.value = T.leakPulseDepth;
        voice.pulse.connect(pulseDepth).connect(pulseGain.gain);
        voice.nodes.push(pulseDepth);
        this.leaks.set(leak.id, voice);
      }
      const urgency = clamp(leak.urgency, 0);
      smooth(voice.pulse!.frequency, T.leakPulseMinHz + urgency * T.leakPulseRangeHz, now);
      smooth(voice.pitch!.frequency, T.leakToneFrequency + urgency * T.leakUrgencyFrequencyRange - clamp(leak.sealProgress, 0) * T.sealPitchDropHz, now);
      this.spatialize(voice, leak.apparentPosition, leak.pathDistance, leak.occluded,
        this.volumes.leaks * this.worldMuffle() * (1 + urgency * T.leakUrgencyGainRange));
    }
    for (const [id, voice] of this.leaks) {
      if (!seen.has(id)) { this.retire(voice, now); this.leaks.delete(id); }
    }
    const seenUpgrades = new Set<string>();
    for (const interactive of this.scene.interactives ?? []) {
      if (interactive.kind !== "upgrade" || seenUpgrades.has(interactive.id)) continue;
      seenUpgrades.add(interactive.id);
      let voice = this.upgrades.get(interactive.id);
      if (!voice) {
        voice = this.createVoice();
        const pulseGain = context.createGain();
        pulseGain.gain.value = 1 - T.leakPulseDepth;
        pulseGain.connect(voice.envelope);
        voice.nodes.push(pulseGain);
        this.tone(voice, T.beaconFrequency, T.signalLevel, "sine", pulseGain);
        const pulse = this.oscillator(voice, T.beaconModRate);
        const depth = context.createGain();
        depth.gain.value = T.leakPulseDepth;
        pulse.connect(depth).connect(pulseGain.gain);
        voice.nodes.push(depth);
        this.upgrades.set(interactive.id, voice);
      }
      this.spatialize(voice, interactive.apparentPosition, interactive.pathDistance, interactive.occluded, this.volumes.comms * this.worldMuffle());
    }
    for (const [id, voice] of this.upgrades) {
      if (!seenUpgrades.has(id)) { this.retire(voice, now); this.upgrades.delete(id); }
    }
    for (const [voice, effect] of this.effects) {
      const audible = !effect.pip || this.pipIntelligible();
      this.spatialize(voice, effect.position, 0, false,
        effect.gain * this.volumes[effect.category] * (effect.world ? this.worldMuffle() : 1) * (audible ? 1 : 0));
    }
    const roomIndex: Record<AudioRoom, number> = { hub: 0, hydroponics: 1, reactor: 2, "bio-lab": 3, comms: 4 };
    const legacySpeechDuck = this.scene.communicatorMode === undefined && this.scene.speechActive ? T.ambienceDuck : 1;
    const ambienceLevel = T.ambienceLevel * this.volumes.ambience * this.worldMuffle() * clamp(this.scene.ambienceGain) * legacySpeechDuck;
    if (this.scene.ambienceSources !== undefined) {
      if (this.ambience) {
        this.ambience.oscillator.stop();
        this.ambience.oscillator.disconnect();
        this.ambience.gain.disconnect();
        this.ambience = undefined;
      }
      const seenAmbience = new Set<string>();
      for (const source of this.scene.ambienceSources) {
        if (seenAmbience.has(source.id)) continue;
        seenAmbience.add(source.id);
        let voice = this.ambientSources.get(source.id);
        if (!voice) {
          voice = this.createVoice();
          voice.pitch = this.tone(voice, T.ambienceFrequencies[roomIndex[source.room]] * 3, 1, "sawtooth");
          this.ambientSources.set(source.id, voice);
        }
        smooth(voice.pitch!.frequency, T.ambienceFrequencies[roomIndex[source.room]] * 3, now);
        this.spatialize(voice, source.apparentPosition, source.pathDistance, source.occluded, ambienceLevel * clamp(source.gain));
      }
      for (const [id, voice] of this.ambientSources) {
        if (!seenAmbience.has(id)) { this.retire(voice, now); this.ambientSources.delete(id); }
      }
    } else {
      for (const voice of this.ambientSources.values()) this.retire(voice, now);
      this.ambientSources.clear();
      if (!this.ambience) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        gain.gain.value = 0;
        oscillator.type = "sawtooth";
        oscillator.connect(gain).connect(this.output!);
        oscillator.start();
        this.ambience = { oscillator, gain };
      }
      smooth(this.ambience.oscillator.frequency, T.ambienceFrequencies[roomIndex[this.scene.room]] * 3, now);
      smooth(this.ambience.gain.gain, ambienceLevel, now);
    }
    if (this.scene.klaxonActive) {
      if (!this.warning) {
        this.warning = this.createVoice();
        const tone = this.tone(this.warning, T.alarmFrequency, T.signalLevel, "triangle");
        const lfo = this.oscillator(this.warning, T.signalModRate);
        const depth = context.createGain();
        depth.gain.value = T.signalModDepth;
        lfo.connect(depth).connect(tone.frequency);
        this.warning.nodes.push(depth);
      }
      this.spatialize(this.warning, listener.position, 0, false, this.volumes.comms * this.worldMuffle());
    } else if (this.warning) {
      this.retire(this.warning, now);
      this.warning = undefined;
    }
    if (processAim) {
      const angle = this.scene.aim?.angleDegrees;
      if (angle === undefined || Math.abs(angle) > T.aimExitDegrees) this.aimed = false;
      else if (!this.aimed && Math.abs(angle) <= T.aimEnterDegrees) {
        this.aimed = true;
        this.aimTick(this.scene.aim!.position);
      }
    }
  }

  private aimTick(position: AudioVector): void {
    const voice = this.createVoice();
    this.effects.set(voice, { position, category: "comms", gain: 1, world: false, pip: false });
    this.tone(voice, T.aimFrequency, T.commsEffectLevel);
    const now = this.context!.currentTime;
    this.spatialize(voice, position, 0, false, this.volumes.comms);
    voice.envelope.gain.setValueAtTime(1, now);
    voice.envelope.gain.exponentialRampToValueAtTime(T.envelopeFloor, now + T.aimDuration);
    this.scheduleEnd(voice, now + T.aimDuration + T.endDelay);
  }

  private worldMuffle(): number {
    return clamp(this.scene.worldMuffle);
  }

  private pipIntelligible(): boolean {
    return this.scene.communicatorMode !== "outside" && this.scene.speechIntelligible !== false;
  }

  private spatialize(voice: Voice, position: AudioVector, pathDistance: number, occluded: boolean, gain: number): void {
    const now = this.context!.currentTime;
    const listener = this.scene.listener;
    const dx = position[0] - listener.position[0], dy = position[1] - listener.position[1], dz = position[2] - listener.position[2];
    const magnitude = Math.hypot(dx, dy, dz) * Math.hypot(...listener.forward);
    const facing = magnitude ? Math.max(-1, Math.min(1, (dx * listener.forward[0] + dy * listener.forward[1] + dz * listener.forward[2]) / magnitude)) : 1;
    const cutoff = facing >= 0
      ? T.sideCutoff + facing * (T.frontCutoff - T.sideCutoff)
      : T.sideCutoff + (-facing) * (T.rearCutoff - T.sideCutoff);
    const rearGain = 1 - Math.max(0, -facing) * (1 - T.rearGain);
    const distance = Number.isFinite(pathDistance) ? Math.max(0, pathDistance) : 0;
    const attenuation = 1 / (1 + T.distanceFalloff * Math.max(0, distance - T.fullGainDistance));
    smooth(voice.gain.gain, gain * attenuation * rearGain * (occluded ? T.wallGainFactor : 1), now);
    smooth(voice.rearFilter.frequency, cutoff, now);
    smooth(voice.wallFilter.frequency, occluded ? T.wallCutoff : T.frontCutoff, now);
    smooth(voice.wallFilter.Q, occluded ? T.wallResonance : 0, now);
    smooth(voice.panner.positionX, position[0], now);
    smooth(voice.panner.positionY, position[1], now);
    smooth(voice.panner.positionZ, position[2], now);
  }

  private createVoice(): Voice {
    const context = this.context!;
    const envelope = context.createGain(), rearFilter = context.createBiquadFilter();
    const wallFilter = context.createBiquadFilter(), gain = context.createGain(), panner = context.createPanner();
    rearFilter.type = wallFilter.type = "lowpass";
    panner.panningModel = "HRTF";
    panner.rolloffFactor = 0;
    gain.gain.value = 0;
    envelope.connect(wallFilter).connect(rearFilter).connect(gain).connect(panner).connect(this.output!);
    return { nodes: [envelope, wallFilter, rearFilter, gain, panner], generators: [], envelope, rearFilter, wallFilter, gain, panner, ended: false };
  }

  private oscillator(voice: Voice, frequency: number, type: OscillatorType = "sine"): OscillatorNode {
    const oscillator = this.context!.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    oscillator.start();
    voice.nodes.push(oscillator);
    voice.generators.push(oscillator);
    return oscillator;
  }

  private tone(voice: Voice, frequency: number, level: number, type: OscillatorType = "sine", output: AudioNode = voice.envelope): OscillatorNode {
    const oscillator = this.oscillator(voice, frequency, type);
    const mix = this.context!.createGain();
    mix.gain.value = level;
    oscillator.connect(mix).connect(output);
    voice.nodes.push(mix);
    return oscillator;
  }

  private addNoise(voice: Voice, level: number, highpass: number, lowpass: number, output: AudioNode = voice.envelope): void {
    const context = this.context!;
    const source = context.createBufferSource(), high = context.createBiquadFilter(), low = context.createBiquadFilter(), mix = context.createGain();
    source.buffer = this.noise!;
    source.loop = true;
    high.type = "highpass"; high.frequency.value = highpass;
    low.type = "lowpass"; low.frequency.value = lowpass;
    mix.gain.value = level;
    source.connect(high).connect(low).connect(mix).connect(output);
    source.start();
    voice.nodes.push(source, high, low, mix);
    voice.generators.push(source);
  }

  private scheduleEnd(voice: Voice, time: number): void {
    voice.generators[0].onended = () => {
      if (voice.ended) return;
      voice.ended = true;
      for (const node of voice.nodes) node.disconnect();
      this.effects.delete(voice);
    };
    for (const generator of voice.generators) {
      try { generator.stop(time); } catch { /* Already stopped or ended. */ }
    }
  }

  private retire(voice: Voice, now: number): void {
    if (voice.ended) return;
    voice.envelope.gain.cancelScheduledValues(now);
    voice.envelope.gain.setTargetAtTime(0, now, T.release);
    this.scheduleEnd(voice, now + T.retireDelay);
  }
}
