import type { AudioEffect, AudioRoom } from "./audio";

export type SoundSample = AudioEffect | "leak" | "upgrade" | "aim" | `ambience-${AudioRoom}`;

const samples: { id: SoundSample; label: string; description: string }[] = [
  { id: "leak", label: "Leak hiss", description: "A coolant leak hisses and pulses faster as it becomes more urgent." },
  { id: "upgrade", label: "Upgrade beacon", description: "A pulsing beacon points toward a collectible upgrade." },
  { id: "aim", label: "Aim tick", description: "A short tick sounds when you face a nearby interactive target." },
  { id: "footstep", label: "Footstep", description: "Footsteps indicate movement in the mouse-suit." },
  { id: "bump", label: "Collision", description: "A bump sounds in the direction of a wall or obstacle." },
  { id: "doorway", label: "Doorway", description: "A tone marks entry into another room." },
  { id: "cardinal", label: "Cardinal heading", description: "A tone marks a turn to a cardinal direction." },
  { id: "klaxon", label: "Klaxon", description: "The alarm warns that the emergency is beginning." },
  { id: "pip", label: "Pip message", description: "The communicator sounds before a message; use inside mode to hear Pip clearly." },
  { id: "scan", label: "Scan", description: "A tone confirms that a scan was triggered." },
  { id: "success", label: "Success", description: "A two-tone signal confirms a sealed leak or collected upgrade." },
  { id: "ambience-hub", label: "Hub ambience", description: "The background hum of the central hub." },
  { id: "ambience-hydroponics", label: "Hydroponics ambience", description: "The background hum of Hydroponics." },
  { id: "ambience-reactor", label: "Reactor ambience", description: "The background hum of the Reactor." },
  { id: "ambience-bio-lab", label: "Bio-Lab ambience", description: "The background hum of the Bio-Lab." },
  { id: "ambience-comms", label: "Comms ambience", description: "The background hum of Comms." },
];

export function LearnSounds({ onPlay, onStop, onBack, error }: {
  onPlay: (sample: SoundSample) => void;
  onStop: () => void;
  onBack: () => void;
  error: string;
}) {
  return <section className="panel" aria-labelledby="sounds-heading">
    <h2 id="sounds-heading" tabIndex={-1} data-screen-heading>Learn Sounds</h2>
    <p>Choose a sound to hear an example. Continuous sounds play until you choose another sample or stop.</p>
    <ul className="sound-list">{samples.map((sample) => <li key={sample.id}>
      <button type="button" aria-describedby={`sound-${sample.id}`} onClick={() => onPlay(sample.id)}>{sample.label}</button>
      <p id={`sound-${sample.id}`} className="hint">{sample.description}</p>
    </li>)}</ul>
    <div className="actions"><button type="button" className="secondary" onClick={onStop}>Stop sample</button><button type="button" className="secondary" onClick={onBack}>Back</button></div>
    {error && <p role="status">{error}</p>}
  </section>;
}
