import type { CardDone } from "@repo/host/command/card-runner";
import {
  type CommandOutput,
  isAnswerOf,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";

export function signedOut({
  answers,
  calls,
  line,
}: CardDone): Promise<CommandOutput | null> {
  const [output] = answers.flatMap((answer) =>
    isAnswerOf("server.removeMember", answer) ||
    isAnswerOf("server.resetMemberPassword", answer)
      ? [answer.output]
      : [],
  );
  const title = calls[0]?.about.title ?? "";
  return Promise.resolve(
    output === undefined
      ? null
      : {
          data: output,
          text: `${line.entry.card.done ?? "Done"} ${quoted(title)}. Devices signed out: ${String(output.devicesSignedOut)}.`,
        },
  );
}

export function linkMade(
  who: string,
): (done: CardDone) => Promise<CommandOutput | null> {
  return ({ answers, line }) => {
    const [link] = answers.flatMap((answer) =>
      isAnswerOf("server.createInvitationLink", answer) ||
      isAnswerOf("server.createResetLink", answer)
        ? [answer.output]
        : [],
    );
    const organization =
      line.shared.organization === null
        ? ""
        : ` --organization ${line.shared.organization}`;
    return Promise.resolve(
      link === undefined
        ? null
        : {
            data: link,
            text: `${link.url}\nGive it to ${who} only: it works once. To end it: verdikt member revoke-link ${link.id}${organization}`,
          },
    );
  };
}
