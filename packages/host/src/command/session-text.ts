import { stripVTControlCharacters } from "node:util";

import { table } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type { FoundSession } from "@repo/host/command/session-following";
import type { Session } from "@repo/sdk";

const SAID: Readonly<Record<Session["status"], string>> = {
  "needs-input": "needs you",
  failed: "failed",
  idle: "idle",
  unread: "unread",
  working: "working",
};

const ESCAPE = "\u001B";
const CURSOR_FORWARD = new RegExp(String.raw`${ESCAPE}\[(\d*)C`, "gu");
const SPACES_AT_END = /[ \t]+$/gmu;
const BLANK_LINES = /\n{3,}/gu;

export function sessionDoing({
  status,
  markedUnread,
}: Pick<Session, "status" | "markedUnread">): string {
  return status === "idle" && markedUnread ? "unread" : SAID[status];
}

export function sessionTable(found: readonly FoundSession[]): string {
  const ids = found.map(({ session }) => session.id);
  const several = new Set(found.map(({ task }) => task.id)).size > 1;
  return table(found, {
    none: "No session.",
    columns: [
      { head: "session", cell: ({ session }) => shortIdOf(session.id, ids) },
      { head: "title", cell: ({ session }) => session.title },
      { head: "state", cell: ({ session }) => session.state },
      { head: "doing", cell: ({ session }) => sessionDoing(session) },
      ...(several
        ? [
            {
              head: "task",
              cell: ({ task }: FoundSession) => task.title,
              spare: true,
            },
          ]
        : []),
      {
        head: "last active",
        cell: ({ session }) => session.lastActiveAt,
        spare: true,
      },
    ],
  });
}

export function screenText(screen: string): string {
  const spaced = screen.replaceAll(CURSOR_FORWARD, (_, count: string) =>
    " ".repeat(Number(count === "" ? "1" : count)),
  );
  return stripVTControlCharacters(spaced)
    .replaceAll("\r", "")
    .replaceAll(SPACES_AT_END, "")
    .replaceAll(BLANK_LINES, "\n\n")
    .trim();
}
