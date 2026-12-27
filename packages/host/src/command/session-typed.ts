import { failureOf } from "@repo/host/command/command-failure";
import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  type FoundSession,
  SessionFollowing,
} from "@repo/host/command/session-following";

const NOT_READY = "SESSION.NOT_READY";

export function noAgentIn(
  sessionId: string,
): (error: unknown) => Promise<unknown> {
  return (error) => {
    const { code } = failureOf(error);
    return Promise.resolve(
      code === NOT_READY
        ? new CommandRefusal({
            code,
            message: "The session has no agent ready to be typed in.",
            help: `verdikt session on ${shortIdOf(sessionId)}`,
          })
        : error,
    );
  };
}

export async function sessionToTypeIn(
  at: RunnerPlace,
  word: string,
): Promise<FoundSession> {
  const { id, title } =
    word === ""
      ? await at.names.own("session")
      : await at.names.find("session", word);
  if (id === at.own.sessionId) {
    throw new CommandRefusal({
      code: "COMMAND.OWN_SESSION",
      message: "This is your own session: nobody types in it for you.",
      help: "verdikt session list",
    });
  }
  const found = await new SessionFollowing(at).find(id);
  if (found === null) {
    throw new CommandRefusal({
      code: "COMMAND.SESSION_ARCHIVED",
      message: `${quoted(title)} is archived.`,
      help: `verdikt session restore ${shortIdOf(id)}`,
    });
  }
  if (found.session.state === "off") {
    throw new CommandRefusal({
      code: "SESSION.OFF",
      message: `${quoted(title)} is off.`,
      help: `verdikt session on ${shortIdOf(id)}`,
    });
  }
  return found;
}
