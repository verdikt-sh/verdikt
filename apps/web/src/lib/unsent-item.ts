import type { UnsentItem } from "@repo/sdk";

import { formatCounted, type Noun } from "~/lib/format";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

type Named = Pick<
  UnsentItem,
  "kind" | "title" | "path" | "taskTitle" | "deleted"
>;

export type NotSent = {
  count: number;
  waiting: number;
  trouble: boolean;
  offline: boolean;
};

export const NOTHING_NOT_SENT: NotSent = {
  count: 0,
  waiting: 0,
  trouble: false,
  offline: false,
};

const REPLY: Noun = { one: "reply waits", other: "replies wait" };

const WITH_REPLIES: Noun = { one: "reply", other: "replies" };

const CHANGE: Noun = { one: "change", other: "changes" };

const REACH: Noun = {
  one: "change has not reached your team",
  other: "changes have not reached your team",
};

const WAIT: Noun = {
  one: "change waits on this device",
  other: "changes wait on this device",
};

const WAIT_TOO: Noun = {
  one: "more change waits on this device",
  other: "more changes wait on this device",
};

const RETURN: Noun = {
  one: "change is not on the server yet. It comes back",
  other: "changes are not on the server yet. They come back",
};

const NAMED_BY_TITLE: ReadonlySet<UnsentItem["kind"]> = new Set([
  "task",
  "document",
  "automation",
]);

const MOST_SHOWN = 99;
const NUMBER = new Intl.NumberFormat("en");

const HEADINGS: Record<
  UnsentItem["kind"],
  { written: (item: Named) => string; deleted: (item: Named) => string }
> = {
  task: {
    written: ({ title }) => title,
    deleted: ({ title }) => (title === "" ? "a task" : `“${title}”`),
  },
  document: {
    written: ({ title }) => title,
    deleted: ({ title }) => (title === "" ? "a document" : title),
  },
  thread: {
    written: (item) => onFile("Comment", item),
    deleted: (item) => onFile("a comment", item),
  },
  comment: {
    written: (item) => onFile("Comment", item),
    deleted: (item) => onFile("a comment", item),
  },
  resolution: {
    written: (item) => onFile("Resolved thread", item),
    deleted: (item) => onFile("a comment", item),
  },
  automation: {
    written: ({ title }) => title,
    deleted: ({ title }) => (title === "" ? "an automation" : `“${title}”`),
  },
  label: {
    written: () => "Labels of the task",
    deleted: () => "the labels of a task",
  },
  "label-name": {
    written: () => "Name of a label",
    deleted: ({ title }) =>
      title === "" ? "the name of a label" : `the name of ${title}`,
  },
  activity: {
    written: () => "Activity of the task",
    deleted: () => "the activity of a task",
  },
};

function onFile(what: string, { path }: Named): string {
  const file = path?.split("/").at(-1);
  return file === undefined ? what : `${what} on ${file}`;
}

export function unsentHeading(item: Named): string {
  const { written, deleted } = HEADINGS[item.kind];
  return item.deleted ? `Deletion of ${deleted(item)}` : written(item);
}

export function unsentExcerpt({ kind, title, deleted }: Named): string | null {
  return deleted || title === "" || NAMED_BY_TITLE.has(kind) ? null : title;
}

export function unsentHeadingInTask(item: Named): string {
  return item.kind === "task" && !item.deleted
    ? "The task itself"
    : unsentHeading(item);
}

export function unsentLine(item: Named): string {
  return unsentExcerpt(item) ?? unsentHeading(item);
}

export function repliesInside({
  kind,
  inside,
}: Pick<UnsentItem, "kind" | "inside">): string | null {
  return kind === "thread" && inside > 1
    ? `${formatCounted(inside - 1, REPLY)} with it`
    : null;
}

export function unsentSubject({
  kind,
  inside,
}: Pick<UnsentItem, "kind" | "inside">): string {
  if (kind !== "thread" || inside < 2) {
    return "Your team has not received this";
  }
  const replies = inside - 1;
  return replies === 1
    ? "Your team has not received this thread or its reply"
    : `Your team has not received this thread or its ${formatCounted(replies, WITH_REPLIES)}`;
}

export function unsentMark({
  kind,
  inside,
}: Pick<UnsentItem, "kind" | "inside">): string {
  return kind === "thread" && inside > 1
    ? "Thread not sent"
    : UNSENT_TEXTS.mark;
}

export function formatNotSent(count: number): string {
  return count > MOST_SHOWN
    ? `${NUMBER.format(MOST_SHOWN)}+ not sent`
    : `${NUMBER.format(count)} not sent`;
}

export function formatChangesNotSent(count: number): string {
  return `${formatCounted(count, CHANGE)} not sent`;
}

function formatNotReached(count: number): string {
  return formatCounted(count, REACH);
}

export function formatWaitingHere(count: number): string {
  return formatCounted(count, WAIT);
}

export function formatUnsentReturns(count: number): string {
  return `${formatCounted(count, RETURN)} to Personal too.`;
}

export function notSentTotal({
  count,
  waiting,
}: Pick<NotSent, "count" | "waiting">): number {
  return count + waiting;
}

export function notSentTitle({ trouble, offline }: NotSent): string {
  return trouble && !offline ? UNSENT_TEXTS.trouble : UNSENT_TEXTS.mark;
}

export function waitingSaid({
  count,
  waiting,
  trouble,
  offline,
}: NotSent): string | null {
  const waits =
    waiting === 0
      ? null
      : formatCounted(waiting, count === 0 ? WAIT : WAIT_TOO);
  if (offline) {
    return waits === null ? null : `${waits} until the server is back.`;
  }
  return trouble
    ? [
        ...(waits === null ? [] : [`${waits}.`]),
        "Verdikt keeps trying, and still receives your team’s work.",
      ].join(" ")
    : waits === null
      ? null
      : `${waits}.`;
}

export function notSentSaid(notSent: NotSent): string {
  return [
    notSent.count === 0 ? null : `${formatNotReached(notSent.count)}.`,
    waitingSaid(notSent),
  ]
    .filter((part) => part !== null)
    .join(" ");
}
