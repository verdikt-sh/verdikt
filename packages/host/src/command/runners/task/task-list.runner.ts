import { everyArchived, putAway } from "@repo/host/command/archived-tasks";
import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  type ReadingHost,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { table } from "@repo/host/command/command-text";
import { afterEachChange } from "@repo/host/command/command-watch";
import { everyTaskOf, runsOfTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";
import { stateOf } from "@repo/host/command/run-listing";
import { audienceIn, audienceNames } from "@repo/host/command/task-audience";
import type { Task } from "@repo/sdk";

const DOING_FIRST = [
  ["needs-input", "needs you"],
  ["failed", "failed"],
  ["working", "working"],
  ["unread", "unread"],
] as const;

const WAITING_RUNS: ReadonlySet<string> = new Set(["needs you", "paused"]);

interface ShownRun {
  readonly runId: string;
  readonly flowName: string;
  readonly state: string;
}

interface ListedTask {
  readonly task: Task;
  readonly doing: string;
  readonly run: ShownRun | null;
}

function doingOf(task: Task, states: readonly string[]): string {
  if (states.some((state) => WAITING_RUNS.has(state))) {
    return "needs you";
  }
  const found = DOING_FIRST.find(([status]) =>
    task.sessions.some((session) => session.status === status),
  );
  return (
    found?.[1] ??
    states.find((state) => state === "running" || state === "failed") ??
    "idle"
  );
}

function rankOf({ pickedUp, pinned }: Task): number {
  if (pickedUp !== null) {
    return 2;
  }
  return pinned ? 0 : 1;
}

function inOrder(tasks: readonly Task[]): Task[] {
  return tasks.toSorted((left, right) => rankOf(left) - rankOf(right));
}

async function tasksOf(at: RunnerPlace): Promise<ListedTask[]> {
  const { tasks, ...conversations } = await at.host.task.list();
  const every = everyTaskOf({ tasks: inOrder(tasks), ...conversations });
  const runs = await runsOfTasks(
    at.host,
    every.map(({ id }) => id),
  );
  return every.map((task) => {
    const own = runs
      .filter(({ taskId }) => taskId === task.id)
      .toSorted((left, right) => right.number - left.number);
    const [latest] = own;
    const states = own.map((run, index) => {
      const state = stateOf(run);
      return state === "failed" && index > 0 ? "over" : state;
    });
    return {
      task,
      doing: doingOf(task, states),
      run:
        latest === undefined
          ? null
          : {
              runId: latest.runId,
              flowName: latest.flowName,
              state: stateOf(latest),
            },
    };
  });
}

export class TaskListRunner implements CommandRunner<"task list"> {
  public async plan({
    options,
    shared,
    at,
  }: RunnerInput<"task list">): Promise<CommandPlan> {
    const { host, signal } = at;
    if (options.archived && options["needs-you"]) {
      throw mistyped(
        "Give --archived or --needs-you, not both: an archived task waits for nobody.",
        "verdikt help task list",
      );
    }
    if (options.archived) {
      return this.archived(host);
    }
    const read = (): Promise<CommandOutput> =>
      this.listed(at, options["needs-you"]);
    if (!shared.watch) {
      return { kind: "show", output: await read() };
    }
    const changes = await Promise.all([
      host.session.watchStatuses(undefined, { signal }),
      host.task.watchRunning(undefined, { signal }),
      host.flow.watchRuns(undefined, { signal }),
    ]);
    return { kind: "watch", pieces: afterEachChange({ changes, read }) };
  }

  private async listed(
    at: RunnerPlace,
    onlyWaiting: boolean,
  ): Promise<CommandOutput> {
    const [everyTask, audiences] = await Promise.all([
      tasksOf(at),
      audienceNames(at.host),
    ]);
    const listed = everyTask.filter(
      ({ doing }) => !onlyWaiting || doing === "needs you",
    );
    const ids = listed.map(({ task }) => task.id);
    return {
      data: {
        tasks: listed.map(({ task, doing, run }) => ({ ...task, doing, run })),
      },
      text: table(listed, {
        none: onlyWaiting ? "No task waits for you." : "No task yet.",
        columns: [
          { head: "id", cell: ({ task }) => shortIdOf(task.id, ids) },
          { head: "title", cell: ({ task }) => task.title },
          ...(listed.some(({ task }) => task.pinned)
            ? [
                {
                  head: "pinned",
                  cell: ({ task }: ListedTask) => task.pinned,
                },
              ]
            : []),
          { head: "state", cell: ({ task }) => task.state },
          { head: "doing", cell: ({ doing }) => doing },
          ...(listed.some(({ run }) => run !== null)
            ? [
                {
                  head: "run",
                  cell: ({ run }: ListedTask) =>
                    run === null ? null : `${run.flowName}: ${run.state}`,
                },
              ]
            : []),
          ...(audiences.size === 0
            ? []
            : [
                {
                  head: "organization",
                  cell: ({ task }: ListedTask) =>
                    audienceIn(audiences, task.orgId),
                  spare: true,
                },
              ]),
          { head: "repo", cell: ({ task }) => task.repoName },
          { head: "branch", cell: ({ task }) => task.branch, spare: true },
        ],
      }),
    };
  }

  private async archived(host: ReadingHost): Promise<CommandPlan> {
    const [archived, here, audiences] = await Promise.all([
      everyArchived(host),
      host.archive.conversationsHere(),
      audienceNames(host),
    ]);
    const readable = new Set([...here.sessions, ...here.conversationTasks]);
    const rows = [
      ...putAway(archived),
      ...archived.sessions.map(
        ({ id, orgId, title, repoName, archivedAt }) => ({
          id,
          orgId,
          title,
          kind: "session",
          place: repoName,
          archivedAt,
        }),
      ),
    ];
    const ids = rows.map(({ id }) => id);
    return show(
      { ...archived, conversationsHere: here },
      table(rows, {
        none: "Nothing is archived.",
        columns: [
          { head: "id", cell: ({ id }) => shortIdOf(id, ids) },
          { head: "kind", cell: ({ kind }) => kind },
          { head: "title", cell: ({ title }) => title },
          ...(audiences.size === 0
            ? []
            : [
                {
                  head: "organization",
                  cell: ({ orgId }: { orgId: string | null }) =>
                    audienceIn(audiences, orgId),
                  spare: true,
                },
              ]),
          { head: "in", cell: ({ place }) => place },
          { head: "archived", cell: ({ archivedAt }) => archivedAt },
          {
            head: "conversation",
            cell: ({ id, kind }) => {
              if (kind === "task") {
                return null;
              }
              return readable.has(id) ? "here" : "not here";
            },
            spare: true,
          },
        ],
      }),
    );
  }
}
