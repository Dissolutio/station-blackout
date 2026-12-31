import { useEffect, useRef, useState } from "react";
import { getAudioScene, type GameState, type GameTuning } from "@station-blackout/shared";
import type { GameSession } from "./session";

function TuningField({ name, value, onChange }: { name: string; value: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setDraft(String(value)); }, [value]);
  return <label className="field">{name.replace(/([A-Z])/g, " $1").toLowerCase().replace(/^./, (letter) => letter.toUpperCase())}
    <input type="number" min="0" step="any" value={draft} onFocus={() => { editing.current = true; }} onBlur={() => { editing.current = false; setDraft(String(value)); }} onChange={(event) => {
      const text = event.target.value;
      setDraft(text);
      if (text !== "" && Number.isFinite(Number(text)) && Number(text) >= 0) onChange(Number(text));
    }} />
  </label>;
}

export function DevTools({ session, state }: { session: GameSession; state: GameState }) {
  const [json, setJson] = useState(() => JSON.stringify(state.tuning, null, 2));
  const [message, setMessage] = useState("");
  const scene = getAudioScene(state, session.playerId);
  const rect = (bounds: { minX: number; minZ: number; maxX: number; maxZ: number }) => ({
    x: bounds.minX, y: bounds.minZ, width: bounds.maxX - bounds.minX, height: bounds.maxZ - bounds.minZ,
  });
  const apply = () => {
    try {
      const parsed: unknown = JSON.parse(json);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected an object");
      session.updateTuning(parsed as Partial<GameTuning>);
      setJson(JSON.stringify(session.state.tuning, null, 2));
      setMessage("Tuning applied.");
    } catch {
      setMessage("Invalid tuning JSON.");
    }
  };
  return <details>
    <summary>Developer tools</summary>
    <div className="stack">
      <button type="button" onClick={() => session.skipPhase()}>Skip phase</button>
      <fieldset className="settings-grid"><legend>Live tuning</legend>
        {(Object.keys(state.tuning) as (keyof GameTuning)[]).map((name) =>
          <TuningField key={name} name={name} value={state.tuning[name]} onChange={(value) => {
            session.updateTuning({ [name]: value });
            setJson(JSON.stringify(session.state.tuning, null, 2));
          }} />
        )}
      </fieldset>
      <label className="field">Tuning JSON<textarea rows={10} value={json} onChange={(event) => setJson(event.target.value)} /></label>
      <div className="actions">
        <button type="button" onClick={apply}>Apply tuning</button>
        <button type="button" className="secondary" onClick={() => { session.resetTuning(); setJson(JSON.stringify(session.state.tuning, null, 2)); setMessage("Tuning reset."); }}>Reset tuning</button>
        <button type="button" className="secondary" onClick={() => {
          if (!navigator.clipboard) { setMessage("Clipboard unavailable; select and copy the JSON."); return; }
          void navigator.clipboard.writeText(json).then(() => setMessage("Tuning copied."), () => setMessage("Clipboard unavailable; select and copy the JSON."));
        }}>Copy tuning</button>
      </div>
      <p role="status">{message}</p>
      <h3>Debug map: true and apparent positions</h3>
      <svg viewBox="-34 -34 68 68" role="img" aria-label="Top-down debug map: cyan player, red true leaks, yellow apparent audio sources" style={{ width: "min(100%, 28rem)", background: "#071719" }}>
        {[...state.map.rooms, ...state.map.corridors].map((area) => <rect key={area.id} {...rect(area.bounds)} fill="#294448" stroke="#90b5b2" strokeWidth=".2" />)}
        {state.map.obstacles.map((obstacle) => <rect key={obstacle.id} {...rect(obstacle.bounds)} fill="#67807b" />)}
        {state.leaks.filter((leak) => leak.active && !leak.sealed).map((leak) => <circle key={leak.id} cx={leak.position[0]} cy={leak.position[2]} r=".7" fill="#ff7676" />)}
        {scene.leaks.map((leak) => <circle key={leak.id} cx={leak.apparentPosition[0]} cy={leak.apparentPosition[2]} r=".45" fill="#ffdc70" />)}
        {state.players.map((player) => <circle key={player.id} cx={player.position[0]} cy={player.position[2]} r=".6" fill="#a7eee1" />)}
      </svg>
    </div>
  </details>;
}
