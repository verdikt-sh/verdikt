import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import { noAgentIn, sessionToTypeIn } from "@repo/host/command/session-typed";
import { type SessionKey, sessionKeySchema } from "@repo/sdk/session";

const KEYS = sessionKeySchema.options;
const CHANGES_THE_RIGHTS: SessionKey = "Shift+Tab";

function keyNamed(word: string): SessionKey {
  const lower = word.toLowerCase();
  const found = KEYS.find((key) => key.toLowerCase() === lower);
  if (found === undefined) {
    throw mistyped(
      `There is no key "${word}". The keys are: ${KEYS.join(", ")}.`,
      "verdikt help session press",
    );
  }
  return found;
}

export class SessionPressRunner implements CommandRunner<"session press"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"session press">): Promise<CommandPlan> {
    const keys = words.key.map(keyNamed);
    if (at.actor.kind !== "person" && keys.includes(CHANGES_THE_RIGHTS)) {
      throw new CommandRefusal({
        code: "COMMAND.WIDER_RIGHTS",
        message:
          "Shift+Tab changes what a session may do without asking. Only the user presses it.",
      });
    }
    const {
      session: { id, title },
    } = await sessionToTypeIn(at, words.session);
    const awaited = await at.awaitedIn(id);
    const asks = awaited.map(({ request }) => request).filter(Boolean);
    return {
      kind: "do",
      calls: [
        planned("session.press", {
          input: { sessionId: id, keys },
          about: {
            title,
            id,
            detail: [
              `Keys: ${keys.join(" ")}`,
              ...(asks.length === 0
                ? ["What it waits for is on its screen only."]
                : asks.map((ask) => `It waits for: ${ask}`)),
            ].join("\n"),
            asOf: awaited.map((one) => one.id).join(" "),
          },
        }),
      ],
      failed: noAgentIn(id),
      after: () =>
        Promise.resolve({
          data: { sessionId: id, keys },
          text: `Pressed ${keys.join(" ")} in ${quoted(title)} (${shortIdOf(id)}).`,
        }),
    };
  }
}
