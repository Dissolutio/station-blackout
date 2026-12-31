import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { getAudioScene, type GameEvent, type GameState } from "@station-blackout/shared";
import { AudioEngine } from "./audio";
import { useAnnouncements } from "./announcements";
import { LocalSession, type GameSession } from "./session";
import { loadSettings, saveSettings, type Settings } from "./settings";
import { SettingsPanel } from "./SettingsPanel";
import { DevTools } from "./DevTools";
import { areaLabel, collisionPosition, isUrgentEvent, phaseMessage, randomSeed, resultMessage, shouldAnnounceEvent, startMessage } from "./presentation";
import { LearnSounds, type SoundSample } from "./LearnSounds";
import { playSoundSample } from "./soundSamples";

type Screen = "menu" | "game" | "pause" | "settings" | "sounds" | "result";
type Visual = { update(state: GameState): void; scan(): void; dispose(): void };

function downloadRun(session: GameSession, view: "audio" | "sighted") {
  const url = URL.createObjectURL(new Blob([session.exportRun(view)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `station-blackout-${session.seed}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function eventMessage(state: GameState, event: GameEvent): string | undefined {
  switch (event.type) {
    case "scan": return `Scan: ${event.result.text}`;
    case "collision": return "Blocked by a wall or obstacle.";
    case "leak-found": return "Coolant leak found.";
    case "leak-sealed": return "Coolant leak sealed.";
    case "upgrade-collected": return `${event.upgrade} upgrade collected.`;
    case "phase-changed": return phaseMessage(state, event.phase);
    case "communication": case "status": case "communicator-toggled": return event.text;
    case "win": return "Station secured. You win.";
    case "loss": return "Station integrity lost.";
    default: return undefined;
  }
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("menu");
  const [settingsFrom, setSettingsFrom] = useState<Screen>("menu");
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [session, setSession] = useState<GameSession | null>(null);
  const [snapshot, setSnapshot] = useState<GameState | null>(null);
  const [messages, setMessages] = useState<string[]>([]);
  const [lastMessage, setLastMessage] = useState("");
  const [audioError, setAudioError] = useState("");
  const [visualError, setVisualError] = useState("");
  const [seed, setSeed] = useState("");
  const [speed, setSpeed] = useState(1);
  const audio = useRef<AudioEngine | null>(null);
  const visual = useRef<Visual | null>(null);
  const container = useRef<HTMLDivElement | null>(null);
  const keys = useRef(new Set<string>());
  const last = useRef("");
  const announceRef = useRef<(text: string, assertive?: boolean) => void>(() => {});
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const { announce, silence, regions } = useAnnouncements(settings);
  announceRef.current = announce;
  const isDev = new URLSearchParams(window.location.search).get("dev") === "1";
  const exportView = settings.visual && !visualError ? "sighted" : "audio";

  useEffect(() => { saveSettings(settings); }, [settings]);
  useEffect(() => {
    document.querySelector<HTMLElement>("[data-screen-heading]")?.focus();
  }, [screen]);
  useEffect(() => () => { audio.current?.dispose(); audio.current = null; }, []);

  const startAudio = useCallback(async () => {
    if (!settings.audio) return;
    try {
      const engine = audio.current ?? new AudioEngine();
      audio.current = engine;
      engine.setVolumes({ master: settings.volume, leaks: settings.leaks, ambience: settings.ambience, movement: settings.movement, comms: settings.comms });
      await engine.start();
      setAudioError("");
    } catch {
      setAudioError("Audio is unavailable in this browser. Text controls remain available.");
    }
  }, [settings]);

  useEffect(() => {
    audio.current?.setVolumes({ master: settings.volume, leaks: settings.leaks, ambience: settings.ambience, movement: settings.movement, comms: settings.comms });
    if (!settings.audio || (screen !== "game" && screen !== "sounds")) audio.current?.stop();
  }, [screen, settings]);

  useEffect(() => {
    if (!session) return;
    let previous = session.state;
    let lastCollisionTick = -Infinity;
    const unsubscribe = session.subscribe((state, events) => {
      setSnapshot(state);
      if (audio.current) {
        try {
          const scene = getAudioScene(state, session.playerId);
          audio.current.update({ ...scene, leaks: [...scene.leaks], speechActive: scene.speechActive || (scene.speechIntelligible && settingsRef.current.speechSynthesis && window.speechSynthesis?.speaking) });
        } catch { setAudioError("Audio scene unavailable."); }
      }
      if (visual.current) {
        try { visual.current.update(state); } catch {
          visual.current.dispose();
          visual.current = null;
          setVisualError("Visual view unavailable. Continue using audio and text.");
        }
      }
      const before = previous.players.find((player) => player.id === session.playerId);
      const player = state.players.find((candidate) => candidate.id === session.playerId);
      if (before && player) {
        if (state.tick % 8 === 0 && Math.hypot(player.position[0] - before.position[0], player.position[2] - before.position[2]) > 0.001) audio.current?.play("footstep", player.position);
        const area = areaLabel(state, player.position);
        if (area && area !== areaLabel(previous, before.position)) {
          audio.current?.play("doorway", player.position);
          const text = `${area}.`;
          last.current = text;
          setLastMessage(text);
          setMessages((items) => [...items.slice(-99), text]);
          announceRef.current(text);
        }
        const quarter = Math.PI / 2;
        if (player.heading !== before.heading && Math.abs(player.heading / quarter - Math.round(player.heading / quarter)) < 0.001) audio.current?.play("cardinal", player.position);
        const interaction = player.interaction;
        if (interaction.kind && interaction.kind !== before.interaction.kind) {
          const text = interaction.kind === "seal" ? "Sealing. Keep holding." : "Collecting. Keep holding.";
          last.current = text;
          setLastMessage(text);
          setMessages((items) => [...items.slice(-99), text]);
          announceRef.current(text);
        }
      }
      previous = state;
      for (const event of events) {
        if (!shouldAnnounceEvent(state, event, session.playerId)) continue;
        if (event.type === "communication" && event.playerId === "station") {
          audio.current?.play("pip");
        }
        if (event.type === "collision") {
          if (before?.moveBlocked || event.tick - lastCollisionTick < 10) continue;
          lastCollisionTick = event.tick;
        }
        const text = event.type === "win" || event.type === "loss" ? resultMessage(state) : eventMessage(state, event);
        if (text) {
          last.current = text;
          setLastMessage(text);
          setMessages((previous) => [...previous.slice(-99), text]);
          // The directional bump already says this when sound is on.
          if (event.type !== "collision" || !settingsRef.current.audio) announceRef.current(text, isUrgentEvent(event));
        }
        if (event.type === "scan") { visual.current?.scan(); audio.current?.play("scan"); }
        if (event.type === "collision") audio.current?.play("bump", collisionPosition(state, event));
        if (event.type === "leak-sealed" || event.type === "upgrade-collected") audio.current?.play("success");
      }
      if (state.phase === "won" || state.phase === "lost") setScreen("result");
    });
    return () => { unsubscribe(); session.dispose(); };
  }, [session]);

  useEffect(() => {
    if (screen !== "game" || !settings.visual || !container.current || !session) return;
    let cancelled = false;
    const target = container.current;
    setVisualError("");
    void import("./visual").then(({ createVisual }) => {
      if (cancelled) return;
      const view = createVisual(target, { reducedMotion: settings.reducedMotion, playerId: session.playerId });
      visual.current = view;
      view.update(session.state);
    }).catch(() => {
      visual.current?.dispose();
      visual.current = null;
      if (!cancelled) setVisualError("Visual view unavailable. Continue using audio and text.");
    });
    return () => { cancelled = true; visual.current?.dispose(); visual.current = null; };
  }, [screen, settings.visual, settings.reducedMotion, session]);

  /** Without a developer seed or an explicit map to replay, every run gets a new map. */
  function begin(practice: boolean, replaySeed?: number) {
    keys.current.clear();
    silence();
    const chosen = replaySeed ?? (isDev && seed.trim() !== "" ? Number(seed) : NaN);
    const next = new LocalSession(Number.isFinite(chosen) ? Math.trunc(chosen) : randomSeed(), practice);
    next.setSpeed(speed);
    setSession(next);
    setSnapshot(next.state);
    const message = startMessage(next.state, settings.strafe);
    setMessages([message]);
    last.current = message;
    setLastMessage(message);
    announce(message);
    setScreen("game");
    void startAudio();
    next.start();
  }

  function pause() {
    keys.current.clear();
    session?.pause();
    audio.current?.stop();
    setScreen("pause");
    announce("Paused.", true);
  }
  function resume() {
    if (!session || session.finished) return;
    void startAudio();
    session.start();
    setScreen("game");
    announce("Resumed.");
  }
  function mainMenu() {
    keys.current.clear();
    session?.pause();
    audio.current?.stop();
    silence();
    setScreen("menu");
  }
  function showSettings() {
    if (screen === "game") { keys.current.clear(); session?.pause(); }
    setSettingsFrom(screen === "game" ? "pause" : screen);
    setScreen("settings");
  }
  function syncKeys() {
    if (!session) return;
    const down = keys.current;
    const axis = (positive: boolean, negative: boolean): -1 | 0 | 1 => positive === negative ? 0 : positive ? 1 : -1;
    const horizontal = axis(down.has("KeyD"), down.has("KeyA"));
    const arrows = axis(down.has("ArrowRight"), down.has("ArrowLeft"));
    session.input({
      move: axis(down.has("KeyW") || down.has("ArrowUp"), down.has("KeyS") || down.has("ArrowDown")),
      turnSteps: arrows || (settings.strafe ? 0 : horizontal),
      strafe: settings.strafe ? horizontal : 0,
      holdInteract: down.has("KeyE"),
    });
  }
  function keyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !session) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable=true]")) return;
    if (["Space", "Enter", "NumpadEnter"].includes(event.code) && target.closest("button, summary")) return;
    if (!event.repeat) void startAudio();
    const key = event.code;
    if (key === "Escape") { event.preventDefault(); pause(); return; }
    if (key === "Enter" || key === "NumpadEnter") { event.preventDefault(); begin(session.practice, session.seed); return; }
    if (["KeyW", "KeyA", "KeyS", "KeyD", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) {
      event.preventDefault(); keys.current.add(key); syncKeys(); return;
    }
    if (event.repeat) return;
    if (key === "Space") { event.preventDefault(); session.input({ scan: true }); }
    if (key === "KeyC") session.input({ communicate: true });
    if (key === "KeyT") session.input({ status: true });
    if (key === "KeyR" && last.current) announce(last.current, true);
  }
  function keyUp(event: ReactKeyboardEvent<HTMLElement>) {
    keys.current.delete(event.code);
    syncKeys();
  }
  function hold(key: string, pressed: boolean) {
    if (pressed) void startAudio();
    if (pressed) keys.current.add(key); else keys.current.delete(key);
    syncKeys();
  }
  async function soundSample(kind: SoundSample) {
    await startAudio();
    const engine = audio.current;
    if (!engine || !settings.audio) return;
    playSoundSample(engine, kind);
  }
  const heldButton = (key: string, label: string) => <button type="button"
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); hold(key, true); }}
    onPointerUp={() => hold(key, false)} onPointerCancel={() => hold(key, false)} onLostPointerCapture={() => hold(key, false)}
    onKeyDown={(e) => { if (["Space", "Enter", "NumpadEnter"].includes(e.code)) { e.preventDefault(); e.stopPropagation(); hold(key, true); } }}
    onKeyUp={(e) => { if (["Space", "Enter", "NumpadEnter"].includes(e.code)) { e.preventDefault(); e.stopPropagation(); hold(key, false); } }}
  >{label}</button>;

  return <main className={screen === "game" ? "app playing" : "app"}>
    <header><p className="eyebrow">A station in the dark</p><h1>Station Blackout</h1></header>
    {regions}
    {screen === "menu" && <section className="panel" aria-labelledby="menu-heading">
      <h2 id="menu-heading" tabIndex={-1} data-screen-heading>Mission control</h2>
      <p className="intro">Pilot your mouse-suit through the station. Listen for hissing coolant leaks and hold E to seal them before integrity fails.</p>
      <div className="actions"><button type="button" onClick={() => begin(false)}>Start run</button><button type="button" className="secondary" onClick={() => begin(true)}>Practice</button><button type="button" className="secondary" onClick={() => setScreen("sounds")}>Learn Sounds</button><button type="button" className="secondary" onClick={showSettings}>Settings</button></div>
      <p className="hint">Preparation lasts 45 seconds; collect upgrades by holding E. After the klaxon, locate and seal the leaks. Practice has one untimed leak.</p>
      {isDev && <details><summary>Developer tools</summary><label className="field">Run seed (blank for a new map each run) <input type="number" step="1" value={seed} onChange={(e) => setSeed(e.target.value)} /></label><label className="field">Time scale <input type="number" min=".25" max="8" step=".25" value={speed} onChange={(e) => setSpeed(Math.max(.25, Math.min(8, Number(e.target.value) || 1)))} /></label></details>}
    </section>}
    {screen === "settings" && <SettingsPanel settings={settings} onChange={setSettings} onBack={() => setScreen(settingsFrom)} />}
    {screen === "sounds" && <LearnSounds onPlay={(sample) => { void soundSample(sample); }} onStop={() => audio.current?.stop()} onBack={mainMenu} error={audioError} />}
    {screen === "pause" && session && <section className="panel"><h2 tabIndex={-1} data-screen-heading>Paused</h2><div className="actions"><button onClick={resume}>Resume</button><button className="secondary" onClick={() => begin(session.practice, session.seed)}>Restart</button><button className="secondary" onClick={showSettings}>Settings</button><button className="secondary" onClick={() => downloadRun(session, exportView)}>Export run</button><button className="secondary" onClick={mainMenu}>Main menu</button></div></section>}
    {screen === "game" && session && snapshot && <section role="application" aria-label="Station controls" tabIndex={-1} data-screen-heading onKeyDown={keyDown} onKeyUp={keyUp} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { keys.current.clear(); syncKeys(); } }}>
      <h2>{session.practice ? "Practice" : "Run in progress"}</h2>
      {settings.visual && <div ref={container} className="visual" aria-hidden="true" hidden={visualError !== ""} />}
      {audioError && <p className="warning" role="status">{audioError}</p>}{visualError && <p className="warning" role="status">{visualError}</p>}
      <p className={settings.visual && !visualError ? "latest" : "latest large"}>{lastMessage}</p>
      <div className="panel status-bar"><div className="status"><p>Phase: {snapshot.phase}</p><p>Time: {Math.floor(snapshot.elapsed)} seconds</p><p>Integrity: {Math.max(0, Math.ceil(snapshot.integrity))}%</p><p>Room: {areaLabel(snapshot, snapshot.players[0].position)}</p><p>Communicator: {snapshot.players[0].communicatorMode}</p>{snapshot.players[0].interaction.kind && <p>Interaction: {snapshot.players[0].interaction.progress.toFixed(1)} seconds</p>}</div><button className="secondary" onClick={pause}>Pause</button></div>
      <div className="game-layout"><div className="panel stack">
        <p className="hint">W/S move; A/D or left/right turn. Hold E to interact. Space scans; C toggles the communicator; T reports status; R repeats; Escape pauses; Enter restarts.</p>
        <details open={settings.controlsOpen} onToggle={(event) => { const controlsOpen = event.currentTarget.open; setSettings((current) => current.controlsOpen === controlsOpen ? current : { ...current, controlsOpen }); }}>
          <summary>On-screen buttons</summary>
          <div className="stack"><p className="hint">Press and hold the movement and interact buttons.</p>
            <div className="actions hold-controls">{heldButton("KeyW", "Move forward")}{heldButton("KeyS", "Move backward")}{heldButton("KeyA", settings.strafe ? "Strafe left" : "Turn left")}{heldButton("KeyD", settings.strafe ? "Strafe right" : "Turn right")}{heldButton("KeyE", "Hold to interact")}</div>
            <div className="actions"><button onClick={() => { startAudio(); session.input({ scan: true }); }}>Scan</button><button onClick={() => { startAudio(); session.input({ communicate: true }); }}>Toggle communicator</button><button onClick={() => { startAudio(); session.input({ status: true }); }}>Status</button><button onClick={() => last.current && announce(last.current, true)}>Repeat</button></div>
            <div className="actions"><button className="secondary" onClick={() => begin(session.practice, session.seed)}>Restart</button><button className="secondary" onClick={showSettings}>Settings</button><button className="secondary" onClick={() => downloadRun(session, exportView)}>Export run</button><button className="secondary" onClick={() => { session.end(); setSnapshot(session.state); announce(resultMessage(session.state), true); setScreen("result"); }}>End run</button><button className="secondary" onClick={mainMenu}>Main menu</button></div>
          </div>
        </details>
        {isDev && <DevTools session={session} state={snapshot} />}
      </div><section className="panel" aria-labelledby="log-heading"><h3 id="log-heading">Activity log</h3><div role="log" aria-live="off" aria-labelledby="log-heading"><ol className="log">{messages.map((message, index) => <li key={index}>{message}</li>)}</ol></div></section></div>
    </section>}
    {screen === "result" && session && snapshot && <section className="panel" onKeyDown={(event) => {
      const target = event.target as HTMLElement;
      if (!event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.code === "Enter" || event.code === "NumpadEnter") && !target.closest("button, a, input, select, textarea, [contenteditable=true]")) {
        event.preventDefault();
        begin(session.practice);
      }
    }}><h2 tabIndex={-1} data-screen-heading>Run complete</h2><p>{resultMessage(snapshot)}</p><p className="hint">Press Enter for a new map.</p><h3>Statistics</h3><pre>{JSON.stringify(snapshot.stats, null, 2)}</pre><div className="actions"><button onClick={() => begin(session.practice)}>New run</button><button className="secondary" onClick={() => begin(session.practice, session.seed)}>Replay this map</button><button className="secondary" onClick={() => downloadRun(session, exportView)}>Export run</button><button className="secondary" onClick={mainMenu}>Main menu</button></div></section>}
  </main>;
}
