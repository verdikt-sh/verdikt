import type { CardDone } from "@repo/host/command/card-runner";
import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import {
  type CommandOutput,
  isAnswerOf,
  type OutputAt,
} from "@repo/host/command/command-plan";

type NotificationPermission = OutputAt<"notification.permission">["permission"];

const SETTINGS = "verdikt notification open-settings";

const PERMISSIONS: Readonly<Record<NotificationPermission, string>> = {
  allowed: "The system lets Verdikt notify you.",
  blocked: `The system blocks the notifications of Verdikt. To allow them: ${SETTINGS}`,
  unknown:
    "The system has not said yet whether Verdikt may notify you. Try: verdikt notification test",
};

export function permissionText(permission: NotificationPermission): string {
  return PERMISSIONS[permission];
}

export function notificationTested({
  answers,
}: CardDone): Promise<CommandOutput | null> {
  const [tested] = answers.flatMap((answer) =>
    isAnswerOf("notification.test", answer) ? [answer.output] : [],
  );
  return Promise.resolve(
    tested?.permission === "blocked"
      ? {
          data: tested,
          text: permissionText("blocked"),
          exit: COMMAND_EXIT.refused,
        }
      : { data: tested ?? null, text: "Sent a test notification." },
  );
}
