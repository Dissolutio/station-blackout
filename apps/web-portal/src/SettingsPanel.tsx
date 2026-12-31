import type { Settings } from "./settings";

interface Props {
  settings: Settings;
  onChange: (settings: Settings) => void;
  onBack: () => void;
}

export function SettingsPanel({ settings, onChange, onBack }: Props) {
  function set<K extends keyof Settings>(key: K, value: Settings[K]) {
    onChange({ ...settings, [key]: value });
  }
  return (
    <section className="panel" aria-labelledby="settings-heading">
      <h2 id="settings-heading" tabIndex={-1} data-screen-heading>Settings</h2>
      <div className="settings-grid">
        <label className="check"><input type="checkbox" checked={settings.audio} onChange={(e) => set("audio", e.target.checked)} /> Enable audio</label>
        <label className="field">Master volume <span>{Math.round(settings.volume * 100)}%</span>
          <input type="range" min="0" max="100" value={settings.volume * 100} onChange={(e) => set("volume", Number(e.target.value) / 100)} />
        </label>
        <label className="check"><input type="checkbox" checked={settings.visual} onChange={(e) => set("visual", e.target.checked)} /> Show visual view</label>
        <label className="check"><input type="checkbox" checked={settings.reducedMotion} onChange={(e) => set("reducedMotion", e.target.checked)} /> Reduced motion</label>
        <label className="check"><input type="checkbox" checked={settings.speech} onChange={(e) => set("speech", e.target.checked)} /> Announce activity to screen readers</label>
        <label className="check"><input type="checkbox" checked={settings.speechSynthesis} onChange={(e) => set("speechSynthesis", e.target.checked)} /> Speak announcements aloud</label>
        <label className="field">Speech rate <span>{settings.speechRate.toFixed(1)}×</span>
          <input type="range" min="0.5" max="2" step="0.1" value={settings.speechRate} onChange={(e) => set("speechRate", Number(e.target.value))} />
        </label>
        <label className="check"><input type="checkbox" checked={settings.strafe} onChange={(e) => set("strafe", e.target.checked)} /> A and D strafe instead of turn</label>
        {(["leaks", "ambience", "movement", "comms"] as const).map((name) =>
          <label className="field" key={name}>{name[0].toUpperCase() + name.slice(1)} volume <span>{Math.round(settings[name] * 100)}%</span>
            <input type="range" min="0" max="100" value={settings[name] * 100} onChange={(e) => set(name, Number(e.target.value) / 100)} />
          </label>
        )}
        <p className="hint">Audio starts after a game interaction. The game can be played without the visual view.</p>
        <div><button type="button" onClick={onBack}>Back</button></div>
      </div>
    </section>
  );
}
