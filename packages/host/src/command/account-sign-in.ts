import {
  AgentAccounts,
  signedInText,
  signInFailed,
} from "@repo/host/command/agent-accounts";
import type {
  CommandOutput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import type { NamedObject } from "@repo/host/command/object-names";

interface FollowSignInOptions {
  readonly account: NamedObject;
  readonly until: "link" | "end";
  readonly isTold?: boolean;
}

function linkText(
  { id, title }: NamedObject,
  { url, manualUrl }: { url: string; manualUrl: string | null },
): string {
  return [
    `Sign in to ${title} in your browser:`,
    url,
    ...(manualUrl === null
      ? []
      : [
          "On another device, open this one, then give the code it shows:",
          manualUrl,
        ]),
    ...(manualUrl === null
      ? []
      : [`With a code: verdikt account sign-in ${id} --code <code>`]),
    `Give up: verdikt account sign-in ${id} --cancel`,
  ].join("\n");
}

export async function followSignIn(
  at: RunnerPlace,
  { account, until, isTold = false }: FollowSignInOptions,
): Promise<CommandOutput> {
  const { id, title } = account;
  for await (const change of new AgentAccounts(at).signInOf(id)) {
    switch (change.kind) {
      case "started": {
        break;
      }
      case "link": {
        const { url, manualUrl } = change;
        const data = { accountId: id, url, manualUrl };
        const text = linkText(account, change);
        if (until === "link") {
          return { data, text };
        }
        if (!isTold) {
          at.say(text, data);
        }
        break;
      }
      case "signed-in": {
        const { email } = change;
        return {
          data: { accountId: id, email },
          text: signedInText(id, { email, title }),
        };
      }
      case "failed": {
        throw signInFailed(change);
      }
      case "cancelled": {
        throw new CommandRefusal({
          code: "COMMAND.NOT_SIGNED_IN",
          message: "The sign-in was given up. Nothing was changed.",
        });
      }
    }
  }
  throw signInFailed({ reason: "not-signed-in", email: null });
}
