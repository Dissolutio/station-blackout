export interface Settings {
  audio: boolean;
  volume: number;
  visual: boolean;
  reducedMotion: boolean;
  speech: boolean;
  speechSynthesis: boolean;
  speechRate: number;
  strafe: boolean;
  controlsOpen: boolean;
  leaks: number;
  ambience: number;
  movement: number;
  comms: number;
}

export const defaultSettings: Settings = {
  audio: true,
  volume: 0.7,
  visual: false,
  reducedMotion: false,
  speech: true,
  speechSynthesis: false,
  speechRate: 1,
  strafe: false,
  controlsOpen: false,
  leaks: 0.7,
  ambience: 0.7,
  movement: 0.7,
  comms: 0.7,
};

const key = "station-blackout-settings";

export function loadSettings(): Settings {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!saved || typeof saved !== "object") return { ...defaultSettings };
    const values = saved as Partial<Settings>;
    const volume = (value: unknown, fallback: number) => typeof value === "number" && Number.isFinite(value)
      ? Math.max(0, Math.min(1, value)) : fallback;
    return {
      audio: typeof values.audio === "boolean" ? values.audio : defaultSettings.audio,
      volume: typeof values.volume === "number" && Number.isFinite(values.volume)
        ? Math.max(0, Math.min(1, values.volume)) : defaultSettings.volume,
      visual: typeof values.visual === "boolean" ? values.visual : defaultSettings.visual,
      reducedMotion: typeof values.reducedMotion === "boolean" ? values.reducedMotion : defaultSettings.reducedMotion,
      speech: typeof values.speech === "boolean" ? values.speech : defaultSettings.speech,
      speechSynthesis: typeof values.speechSynthesis === "boolean" ? values.speechSynthesis : defaultSettings.speechSynthesis,
      speechRate: typeof values.speechRate === "number" && Number.isFinite(values.speechRate) ? Math.max(0.5, Math.min(2, values.speechRate)) : defaultSettings.speechRate,
      strafe: typeof values.strafe === "boolean" ? values.strafe : defaultSettings.strafe,
      controlsOpen: typeof values.controlsOpen === "boolean" ? values.controlsOpen : defaultSettings.controlsOpen,
      leaks: volume(values.leaks, defaultSettings.leaks),
      ambience: volume(values.ambience, defaultSettings.ambience),
      movement: volume(values.movement, defaultSettings.movement),
      comms: volume(values.comms, defaultSettings.comms),
    };
  } catch {
    return { ...defaultSettings };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(key, JSON.stringify(settings));
  } catch {
    // The game remains playable when browser storage is unavailable.
  }
}
