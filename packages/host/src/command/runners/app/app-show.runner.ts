import type {
  CommandPlan,
  CommandRunner,
  RunnerInput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { planned } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import {
  type NamedObject,
  objectNamed,
  objectNamedOrNull,
} from "@repo/host/command/object-names";
import type { AppLink } from "@repo/sdk/electron-bridge";

interface ShownTask extends NamedObject {
  readonly memberTask: boolean;
}

interface ShownPlace {
  readonly link: AppLink | null;
  readonly title: string | null;
}

const WINDOW: ShownPlace = { link: null, title: null };

async function everyTask({ host }: RunnerPlace): Promise<ShownTask[]> {
  const [{ tasks }, { cards }] = await Promise.all([
    host.task.list(),
    host.team.board(),
  ]);
  const mine = new Set(tasks.map(({ id }) => id));
  return [
    ...tasks.map(({ id, title }) => ({ id, title, memberTask: false })),
    ...cards.flatMap(({ taskId, title }) =>
      mine.has(taskId) ? [] : [{ id: taskId, title, memberTask: true }],
    ),
  ];
}

async function taskNamed(word: string, at: RunnerPlace): Promise<ShownTask> {
  const found = objectNamedOrNull(word, {
    kind: "task",
    list: "verdikt task list",
    objects: await everyTask(at),
  });
  return found ?? { ...(await at.names.find("task", word)), memberTask: false };
}

async function sessionPlace(
  word: string,
  { host, names }: RunnerPlace,
): Promise<ShownPlace> {
  const { id, title } = await names.find("session", word);
  const holder = (await liveTasks(host)).find(({ sessions }) =>
    sessions.some((session) => session.id === id),
  );
  if (holder === undefined) {
    throw mistyped(
      `The session ${quoted(title)} is archived.`,
      "verdikt session restore",
    );
  }
  return {
    title,
    link: {
      kind: "notification",
      target: { kind: "session", taskId: holder.id, sessionId: id },
    },
  };
}

async function documentNamed(
  word: string,
  {
    task: { id, memberTask },
    at: { host, names },
  }: { task: ShownTask; at: RunnerPlace },
): Promise<NamedObject> {
  if (!memberTask) {
    return names.find("document", { word, scope: { taskId: id } });
  }
  const view = await host.team.task({ taskId: id });
  return objectNamed(word, {
    kind: "document",
    list: `verdikt task show ${id}`,
    objects: (view?.documents ?? []).map(({ path, title }) => ({
      id: path,
      title: path.split("/").at(-1) ?? path,
      also: title === null ? [] : [title],
    })),
  });
}

export class AppShowRunner implements CommandRunner<"app show"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"app show">): Promise<CommandPlan> {
    const { link, title } = await this.placeOf({
      task: words.task,
      document: options.document,
      session: shared.session,
      at,
    });
    const text =
      title === null
        ? "Verdikt is in front."
        : `Verdikt is in front, on ${quoted(title)}.`;
    return {
      kind: "do",
      calls: [
        planned("host.appShow", {
          input: { kind: "show", link },
          about: { title },
        }),
      ],
      after: () => Promise.resolve({ data: { shown: link }, text }),
    };
  }

  private async placeOf({
    task,
    document,
    session,
    at,
  }: {
    task: string | null;
    document: string | null;
    session: string | null;
    at: RunnerPlace;
  }): Promise<ShownPlace> {
    if (session !== null) {
      if (task !== null || document !== null) {
        throw mistyped(
          "Name a task, or a session, not both.",
          "verdikt help app show",
        );
      }
      return sessionPlace(session, at);
    }
    if (task === null && document === null) {
      const { sessionId } = at.own;
      return sessionId === null ? WINDOW : sessionPlace(sessionId, at);
    }
    const word = task ?? (await at.names.own("task")).id;
    const shown = await taskNamed(word, at);
    const read =
      document === null
        ? null
        : await documentNamed(document, { task: shown, at });
    return {
      title: read?.title ?? shown.title,
      link: {
        kind: "place",
        taskId: shown.id,
        path: read?.id ?? null,
        orgId: shown.memberTask ? (await at.host.server.get()).shown : null,
        memberTask: shown.memberTask,
      },
    };
  }
}
