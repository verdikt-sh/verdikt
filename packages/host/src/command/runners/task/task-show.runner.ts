import { archivedSessionTable } from "@repo/host/command/archived-reading";
import {
  everyArchived,
  type PutAway,
  putAway,
} from "@repo/host/command/archived-tasks";
import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { mistyped, notFound } from "@repo/host/command/command-refusal";
import { details, table } from "@repo/host/command/command-text";
import { afterEachChange, type Change } from "@repo/host/command/command-watch";
import { CommentNames } from "@repo/host/command/comment-names";
import { liveTasks } from "@repo/host/command/live-tasks";
import {
  activityDoing,
  activityFlow,
} from "@repo/host/command/member-activity";
import { shortIdOf } from "@repo/host/command/object-names";
import { RunListing } from "@repo/host/command/run-listing";
import { sessionTable } from "@repo/host/command/session-text";
import { audienceName } from "@repo/host/command/task-audience";
import type { Document, MemberTaskView, Task } from "@repo/sdk";
import type { ArchivedTaskView } from "@repo/sdk/archive";

type Named = Awaited<ReturnType<CommentNames["task"]>>;

type MemberTask = NonNullable<MemberTaskView>;

const PUT_BACK =
  "Verdikt closed while it changed the files of this worktree, and put them all back: nothing was lost";

function documentTable(
  documents: readonly Pick<Document, "path" | "title">[],
): string {
  return table(documents, {
    none: "No document.",
    columns: [
      { head: "document", cell: ({ path }) => path.split("/").at(-1) ?? path },
      { head: "title", cell: ({ title }) => title },
    ],
  });
}

async function portOf(
  { host }: RunnerPlace,
  { id, state, worktree }: Task,
): Promise<number | null> {
  return state === "on" && worktree.status === "ready"
    ? (await host.script.get({ taskId: id, script: "launch" })).port
    : null;
}

function memberText({ task, member, activity, documents }: MemberTask): string {
  return [
    details([
      ["task", shortIdOf(task.taskId)],
      ["title", task.title],
      ["member", member.name],
      ["repo", task.repoName],
      ["branch", task.branch],
      ["doing", activityDoing(activity)],
      ...(activity === null
        ? []
        : [["sessions", String(activity.sessions)] as const]),
      ["flow", activityFlow(activity)],
      ["created", task.createdAt],
      ...(task.archivedAt === null
        ? []
        : [["archived", task.archivedAt] as const]),
    ]),
    documentTable(
      documents.map(({ path, title }) => ({ path, title: title ?? "" })),
    ),
  ].join("\n\n");
}

const FILES: Readonly<Record<ArchivedTaskView["files"], string>> = {
  gone: "its worktree was put away",
  here: "still on this device",
  checkout: "it worked on your checkout",
};

async function automationOf(
  { host }: Pick<RunnerPlace, "host">,
  taskId: string,
): Promise<string | null> {
  const { runs } = await host.automation.runsOfTasks({ taskIds: [taskId] });
  return runs[0]?.automationName ?? null;
}

function viewed({
  id,
  title,
  repoName,
  archivedAt,
}: ArchivedTaskView): PutAway {
  return { id, title, kind: "task", place: repoName, archivedAt };
}

function archivedText(
  { id, title, kind, place, archivedAt }: PutAway,
  { view, more }: { view: ArchivedTaskView | null; more: readonly string[] },
): string {
  const short = shortIdOf(id);
  return [
    details([
      [kind, short],
      ["title", title],
      ["state", "archived"],
      ["in", place],
      ["archived", archivedAt],
      ...(view === null
        ? []
        : [
            ["branch", view.branch] as const,
            ["files", FILES[view.files]] as const,
          ]),
    ]),
    ...more,
    `Bring it back: verdikt task restore ${short}`,
  ].join("\n\n");
}

export class TaskShowRunner implements CommandRunner<"task show"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"task show">): Promise<CommandPlan> {
    const named = await new CommentNames(at).task(words.task);
    const read = (): Promise<CommandOutput> => this.read(at, named);
    if (!shared.watch) {
      return { kind: "show", output: await read() };
    }
    return {
      kind: "watch",
      pieces: afterEachChange({
        changes: await this.changesOf(at, named),
        read,
      }),
    };
  }

  private async changesOf(
    { host, signal }: RunnerPlace,
    { id, memberTask }: Named,
  ): Promise<Change[]> {
    if (memberTask) {
      const view = await host.team.task({ taskId: id });
      const after = view?.next ?? 0;
      return [await host.team.watchTask({ taskId: id, after }, { signal })];
    }
    return Promise.all([
      host.session.watchStatuses(undefined, { signal }),
      host.task.watchRunning(undefined, { signal }),
      host.flow.watchRuns(undefined, { signal }),
      host.document.watchList({ taskId: id, after: 0 }, { signal }),
    ]);
  }

  private read(at: RunnerPlace, named: Named): Promise<CommandOutput> {
    return named.memberTask ? this.ofMember(at, named) : this.own(at, named);
  }

  private async ofMember(
    { host }: RunnerPlace,
    { id, title }: Named,
  ): Promise<CommandOutput> {
    const view = await host.team.task({ taskId: id });
    if (view === null) {
      throw mistyped(
        `"${title}" is not shared any more.`,
        "verdikt task board",
      );
    }
    const { next: _next, ...shown } = view;
    return { data: { kind: "member", ...shown }, text: memberText(view) };
  }

  private async own(
    at: RunnerPlace,
    { id, title }: Named,
  ): Promise<CommandOutput> {
    const task =
      (await liveTasks(at.host)).find((one) => one.id === id) ?? null;
    if (task === null) {
      return this.archived(at, { id, title });
    }
    const [
      { documents },
      { runs },
      listing,
      port,
      presence,
      audience,
      { putBack },
      automation,
    ] = await Promise.all([
      at.host.document.list({ taskId: id }),
      at.host.flow.taskRuns({ taskIds: [id] }),
      new RunListing(at).read([{ id, title }]),
      portOf(at, task),
      at.host.task.worktreePresence({ taskId: id }),
      audienceName(at.host, task.orgId),
      at.host.checkpoint.putBack({ taskId: id }),
      automationOf(at, id),
    ]);
    return {
      data: {
        kind: "own",
        task,
        port,
        presence: presence.kind,
        filesPutBack: putBack,
        automation,
        documents,
        runs,
      },
      text: [
        details([
          ["task", shortIdOf(id)],
          ["title", task.title],
          ["state", task.state],
          ["repo", task.repoName],
          ["organization", audience],
          ["branch", task.branch],
          ...(automation === null ? [] : [["automation", automation] as const]),
          [
            "folder",
            task.worktree.status === "ready"
              ? task.worktree.path
              : `${task.worktree.status}${task.worktree.failure === null ? "" : `: ${task.worktree.failure}`}`,
          ],
          ...(presence.kind === "missing"
            ? [
                [
                  "missing",
                  `make it again: verdikt task restore-worktree ${shortIdOf(id)}`,
                ] as const,
              ]
            : []),
          ...(task.worktree.status === "failed"
            ? [
                [
                  "fix",
                  `try again: verdikt task retry-worktree ${shortIdOf(id)}`,
                ] as const,
              ]
            : []),
          ...(putBack ? [["put back", PUT_BACK] as const] : []),
          ...(port === null ? [] : [["port", String(port)] as const]),
          ...(task.pickedUp === null
            ? []
            : [["picked up from", task.pickedUp.memberName] as const]),
        ]),
        sessionTable(task.sessions.map((session) => ({ session, task }))),
        documentTable(documents),
        ...(runs.length === 0 ? [] : [listing.text]),
      ].join("\n\n"),
    };
  }

  private async archived(
    at: RunnerPlace,
    { id, title }: Pick<Named, "id" | "title">,
  ): Promise<CommandOutput> {
    const { host } = at;
    const [archived, view] = await Promise.all([
      everyArchived(host),
      host.archive.task({ taskId: id }),
    ]);
    const found =
      putAway(archived).find((one) => one.id === id) ??
      (view === null ? undefined : viewed(view));
    if (found === undefined) {
      throw notFound(`"${title}" is gone.`, "verdikt task list");
    }
    const task =
      archived.tasks.find((one) => one.id === id) ??
      archived.flowConversations.find((one) => one.id === id) ??
      archived.toolConversations.find((one) => one.id === id) ??
      null;
    const [{ documents, place }, { conversations }, automation] =
      await Promise.all([
        host.archive.documents({ taskId: id }),
        host.archive.serverConversations({ taskId: id }),
        automationOf(at, id),
      ]);
    const states = new Map(
      conversations.map(({ sessionId, state }) => [sessionId, state]),
    );
    const short = shortIdOf(id);
    return {
      data: {
        kind: "archived",
        task,
        automation,
        view,
        documents,
        documentsPlace: place,
        conversations,
      },
      text: archivedText(found, {
        view,
        more: [
          ...(automation === null ? [] : [`Automation: ${automation}`]),
          ...(view === null ? [] : [archivedSessionTable(view, states)]),
          place === "unreachable"
            ? "Its documents are on the server, which does not answer."
            : documentTable(documents),
          ...(view === null || view.sessions.length === 0
            ? []
            : [
                `Read one: verdikt session conversation <session> --task ${short}`,
              ]),
        ],
      }),
    };
  }
}
