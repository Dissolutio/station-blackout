export interface SpeechOutput {
  speak(text: string, onDone: () => void): void;
  cancel(): void;
}

/**
 * Keeps spoken text current: urgent messages interrupt, and at most one routine
 * message waits. A newer routine message replaces the one that is waiting.
 */
export class SpeechQueue {
  private current = 0;
  private busy = false;
  private waiting: string | undefined;

  constructor(private readonly output: SpeechOutput) {}

  say(text: string, urgent = false): void {
    if (urgent) this.silence();
    if (this.busy) { this.waiting = text; return; }
    this.play(text);
  }

  silence(): void {
    this.current += 1;
    this.busy = false;
    this.waiting = undefined;
    this.output.cancel();
  }

  private play(text: string): void {
    const id = ++this.current;
    this.busy = true;
    this.output.speak(text, () => {
      // Cancelled utterances also report completion; ignore those.
      if (id !== this.current) return;
      this.busy = false;
      const next = this.waiting;
      this.waiting = undefined;
      if (next !== undefined) this.play(next);
    });
  }
}
