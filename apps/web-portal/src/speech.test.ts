import { describe, expect, it } from "vitest";
import { SpeechQueue } from "./speech";

function harness() {
  const spoken: string[] = [];
  const done: (() => void)[] = [];
  let cancels = 0;
  const queue = new SpeechQueue({
    speak: (text, onDone) => { spoken.push(text); done.push(onDone); },
    cancel: () => { cancels += 1; },
  });
  return { queue, spoken, done, cancels: () => cancels };
}

describe("SpeechQueue", () => {
  it("lets urgent speech interrupt and discards routine speech that was waiting", () => {
    const { queue, spoken, done, cancels } = harness();
    queue.say("North Hall.");
    queue.say("North Hydroponics.");
    queue.say("Scan: valve ahead.", true);
    expect(cancels()).toBe(1);
    expect(spoken).toEqual(["North Hall.", "Scan: valve ahead."]);
    done[0]!();
    queue.say("Central Hub.");
    expect(spoken).toHaveLength(2);
    done[1]!();
    expect(spoken).toEqual(["North Hall.", "Scan: valve ahead.", "Central Hub."]);
  });

  it("keeps only the newest waiting message", () => {
    const { queue, spoken, done } = harness();
    queue.say("one");
    queue.say("two");
    queue.say("three");
    done[0]!();
    expect(spoken).toEqual(["one", "three"]);
  });
});
