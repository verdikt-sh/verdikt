import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import { SessionFollowing } from "@repo/host/command/session-following";
import { startingCall } from "@repo/host/command/session-starting";
import { noAgentIn, sessionToTypeIn } from "@repo/host/command/session-typed";

const RUNS_AT_ONCE = /^\s*[!/]/u;

function refuseCommand({ actor }: RunnerPlace, text: string): void {
  if (actor.kind !== "person" && RUNS_AT_ONCE.test(text)) {
    throw new CommandRefusal({
      code: "COMMAND.RUNS_AT_ONCE",
      message:
        'A message that starts with "!" or "/" runs a command in that session. Only the user sends one: say it in words.',
    });
  }
}

export class SessionSendRunner implements CommandRunner<"session send"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"session send">): Promise<CommandPlan> {
    refuseCommand(at, words.text);
    const { session } = await sessionToTypeIn(at, words.session);
    const { id, title } = session;
    const short = shortIdOf(id);
    if (session.status === "needs-input") {
      throw new CommandRefusal({
        code: "SESSION.WAITING_FOR_INPUT",
        message: `${quoted(title)} waits for an answer to what its screen asks: a message would answer it.`,
        help: `verdikt session screen ${short}, then verdikt session press ${short} <key>`,
      });
    }
    return {
      kind: "do",
      lookAgain: `verdikt session screen ${short}`,
      calls: [
        startingCall(id),
        planned("session.send", {
          input: { sessionId: id, text: words.text },
          about: { title, id, detail: words.text },
        }),
      ],
      failed: noAgentIn(id),
      after: (_, { waits }) => {
        const sent = {
          data: { done: [{ id, title }] },
          text: `Sent the message to ${quoted(title)} (${short}). Read what it answers: verdikt session screen ${short}`,
        };
        if (!waits) {
          return Promise.resolve(sent);
        }
        at.say(sent.text, sent.data);
        return new SessionFollowing(at).settled({
          sessionId: id,
          since: session.lastActiveAt,
        });
      },
    };
  }
}
