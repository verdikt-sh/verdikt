import type { CardDone } from "@repo/host/command/card-runner";
import type { CommandOutput } from "@repo/host/command/command-plan";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";

export function renamed(
  noun: "task" | "session",
): (done: CardDone) => Promise<CommandOutput | null> {
  return ({ calls, line }) => {
    const { id = null, title = null } = calls[0]?.about ?? {};
    const now = line.words.title;
    if (id === null || title === null || typeof now !== "string") {
      return Promise.resolve(null);
    }
    const short = shortIdOf(id);
    return Promise.resolve({
      data: { done: [{ id, title: now, before: title }] },
      text: `Renamed ${quoted(title)} (${short}) to ${quoted(now)}. Undo: verdikt ${noun} rename ${short} ${shellWord(title)}`,
    });
  };
}
