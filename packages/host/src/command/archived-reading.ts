import { everyArchived } from "@repo/host/command/archived-tasks";
import type { ReadingHost, RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted, table } from "@repo/host/command/command-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import {
  type NamedObject,
  objectNamed,
  shortIdOf,
} from "@repo/host/command/object-names";
import type {
  ArchivedDocuments,
  ArchivedTaskView,
  ConversationDownload,
  ServerConversationState,
} from "@repo/sdk/archive";

export interface SessionOfTask extends NamedObject {
  readonly taskId: string | null;
}

type Lost = Exclude<ConversationDownload["ended"], "downloaded">;

export const NOT_DOWNLOADED: Readonly<Record<Lost, string>> = {
  corrupted: "what the server sent is damaged",
  interrupted: "the download was cut: try again",
  "app-outdated": "this Verdikt is too old to read it: verdikt update",
  "not-kept": "its organization keeps no conversation",
  "not-shared": "only this device had it, and it is not here any more",
  pruned: "its organization deleted it to save room",
  "server-away": "the server does not answer: try again later",
  "server-outdated": "the server is too old to give it back",
  "signed-out": "you are signed out of its organization",
  "too-large": "it is too large for the server",
};

export async function isArchived(
  host: Pick<ReadingHost, "task">,
  taskId: string,
): Promise<boolean> {
  return !(await liveTasks(host)).some(({ id }) => id === taskId);
}

export function serverPlaceText(
  state: ServerConversationState | undefined,
): string {
  if (state === "available") {
    return "on the server";
  }
  return `gone: ${NOT_DOWNLOADED[state ?? "not-shared"]}`;
}

export function archivedSessionTable(
  { sessions }: Pick<ArchivedTaskView, "sessions">,
  states: ReadonlyMap<string, ServerConversationState>,
): string {
  const ids = sessions.map(({ id }) => id);
  return table(sessions, {
    none: "No session.",
    columns: [
      { head: "session", cell: ({ id }) => shortIdOf(id, ids) },
      { head: "title", cell: ({ title }) => title },
      {
        head: "conversation",
        cell: ({ id, hasConversation }) =>
          hasConversation ? "here" : serverPlaceText(states.get(id)),
      },
      { head: "last active", cell: ({ lastActiveAt }) => lastActiveAt },
    ],
  });
}

export async function archivedDocuments(
  host: Pick<ReadingHost, "archive">,
  taskId: string,
): Promise<ArchivedDocuments> {
  const found = await host.archive.documents({ taskId });
  if (found.place === "unreachable") {
    throw new CommandRefusal({
      code: "COMMAND.SERVER_AWAY",
      message:
        "The documents of this archived task are on the server of its organization, which does not answer.",
      help: "verdikt sync status",
    });
  }
  return found;
}

export async function sessionInTask(
  at: Pick<RunnerPlace, "host" | "names">,
  { word, taskWord }: { word: string; taskWord: string | null },
): Promise<SessionOfTask> {
  if (taskWord === null) {
    const { id, title } = await at.names.find("session", word);
    return { id, title, taskId: null };
  }
  const task = await at.names.find("task", taskWord);
  const view = await at.host.archive.task({ taskId: task.id });
  if (view === null) {
    return { ...(await at.names.find("session", word)), taskId: task.id };
  }
  const found = objectNamed(word, {
    kind: "session",
    list: `verdikt task show ${shortIdOf(task.id)}`,
    objects: view.sessions,
  });
  return { id: found.id, title: found.title, taskId: task.id };
}

export async function taskOfSession(
  { host }: Pick<RunnerPlace, "host">,
  { id, title, taskId }: SessionOfTask,
): Promise<string> {
  if (taskId !== null) {
    return taskId;
  }
  const { sessions } = await everyArchived(host);
  const found =
    sessions.find((session) => session.id === id)?.taskId ??
    (await liveTasks(host)).find((task) =>
      task.sessions.some((session) => session.id === id),
    )?.id;
  if (found === undefined) {
    throw mistyped(
      `Say which task ${quoted(title)} is in, with --task.`,
      "verdikt task list --archived",
    );
  }
  return found;
}
