import { useCallback, useEffect, useRef, useState } from "react";
import type { Settings } from "./settings";
import { SpeechQueue } from "./speech";

type Message = { text: string; id: number };

export function useAnnouncements(settings: Settings) {
  const rate = useRef(settings.speechRate);
  rate.current = settings.speechRate;
  const [voice] = useState(() => "speechSynthesis" in window ? new SpeechQueue({
    speak: (text, onDone) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = rate.current;
      utterance.onend = onDone;
      utterance.onerror = onDone;
      window.speechSynthesis.speak(utterance);
    },
    cancel: () => window.speechSynthesis.cancel(),
  }) : undefined);
  const [polite, setPolite] = useState<Message>({ text: "", id: 0 });
  const [urgent, setUrgent] = useState<Message>({ text: "", id: 0 });
  const announce = useCallback((text: string, assertive = false) => {
    if (!text) return;
    const update = assertive ? setUrgent : setPolite;
    update((previous) => ({ text, id: previous.id + 1 }));
    if (settings.speechSynthesis) voice?.say(text, assertive);
  }, [settings.speechSynthesis, voice]);
  const silence = useCallback(() => voice?.silence(), [voice]);
  useEffect(() => { if (!settings.speechSynthesis) voice?.silence(); }, [settings.speechSynthesis, voice]);
  useEffect(() => () => voice?.silence(), [voice]);
  const regions = <>
    <div className="sr-only" aria-live={settings.speech ? "polite" : "off"} aria-atomic="true"><span key={polite.id}>{polite.text}</span></div>
    <div className="sr-only" aria-live={settings.speech ? "assertive" : "off"} aria-atomic="true"><span key={urgent.id}>{urgent.text}</span></div>
  </>;
  return { announce, silence, regions };
}
