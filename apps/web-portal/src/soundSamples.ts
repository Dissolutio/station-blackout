import type { AudioEngine, AudioRoom, AudioScene } from "./audio";
import type { SoundSample } from "./LearnSounds";

function isAmbience(sample: SoundSample): sample is `ambience-${AudioRoom}` {
  return sample.startsWith("ambience-");
}

export function playSoundSample(engine: Pick<AudioEngine, "update" | "play">, kind: SoundSample): void {
  const example: AudioScene = { listener: { position: [0, 0, 0], forward: [0, 0, -1] }, room: "hub", leaks: [], communicatorMode: "inside", speechIntelligible: true };
  engine.update(example);
  if (kind === "leak") {
    engine.update({ ...example, leaks: [{ id: "sample", apparentPosition: [0, 0, -3], pathDistance: 3, occluded: false, urgency: 0.5, sealProgress: 0 }] });
  } else if (kind === "upgrade") {
    engine.update({ ...example, interactives: [{ id: "sample-upgrade", kind: "upgrade", apparentPosition: [0, 0, -3], pathDistance: 3, occluded: false }] });
  } else if (kind === "aim") {
    engine.update({ ...example, aim: { angleDegrees: 0, position: [0, 0, -3] } });
  } else if (isAmbience(kind)) {
    engine.update({ ...example, room: kind.slice("ambience-".length) as AudioRoom });
  } else {
    engine.play(kind);
  }
}
