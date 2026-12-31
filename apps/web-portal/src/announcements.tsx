import { useCallback, useEffect, useState } from "react";
import type { Settings } from "./settings";

type Message = { text: string; id: number };

export function useAnnouncements(settings: Settings) {
  const [polite, setPolite] = useState<Message>({ text: "", id: 0 });
  const [urgent, setUrgent] = useState<Message>({ text: "", id: 0 });
  const announce = useCallback((text: string, assertive = false) => {
    if (!text) return;
    const update = assertive ? setUrgent : setPolite;
    update((previous) => ({ text, id: previous.id + 1 }));
    if (settings.speechSynthesis && "speechSynthesis" in window) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = settings.speechRate;
      if (assertive) window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    }
  }, [settings.speechRate, settings.speechSynthesis]);
  useEffect(() => () => {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);
  const regions = <>
    <div className="sr-only" aria-live={settings.speech ? "polite" : "off"} aria-atomic="true"><span key={polite.id}>{polite.text}</span></div>
    <div className="sr-only" aria-live={settings.speech ? "assertive" : "off"} aria-atomic="true"><span key={urgent.id}>{urgent.text}</span></div>
  </>;
  return { announce, regions };
}
