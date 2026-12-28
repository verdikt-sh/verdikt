import {
  COMMAND_EXIT,
  type CommandExit,
} from "@repo/host/command/command-exit";
import type {
  CommandOutput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { details } from "@repo/host/command/command-text";
import type { SharedGiven } from "@repo/host/command/command-words";
import { type NamedObject, shortIdOf } from "@repo/host/command/object-names";
import { logText } from "@repo/host/command/script-log";
import type {
  ScriptName,
  ScriptRun,
  ScriptRunChange,
  ScriptRunState,
} from "@repo/sdk";

const SCRIPTS = ["launch", "teardown"] as const;
const PLAYING: ReadonlySet<string> = new Set(["starting", "running"]);

export interface TaskScript {
  readonly task: NamedObject;
  readonly script: ScriptName;
}

export function endOf({ status, end }: ScriptRunState): string | null {
  if (PLAYING.has(status)) {
    return null;
  }
  if (status === "waiting") {
    return "It waits to be trusted.";
  }
  if (status === "idle") {
    return "It has not run.";
  }
  if (status === "absent") {
    return "The repo has no such script.";
  }
  const how =
    end?.failure ?? end?.signal ?? `exit ${String(end?.exitCode ?? 0)}`;
  return status === "declined"
    ? "It was declined."
    : `Ended: ${status}, ${how}.`;
}

export function exitOf({ status }: ScriptRunState): CommandExit {
  if (status === "waiting") {
    return COMMAND_EXIT.personNeeded;
  }
  return status === "passed" || PLAYING.has(status)
    ? COMMAND_EXIT.done
    : COMMAND_EXIT.refused;
}

const READ_AGAIN: ReadonlySet<string> = new Set([
  "idle",
  "absent",
  "declined",
  "failed",
]);

export function nextOf(
  { task, script }: TaskScript,
  { status }: Pick<ScriptRunState, "status">,
): string {
  const verb = READ_AGAIN.has(status) ? "run" : "show";
  return `verdikt script ${verb} ${script} --task ${shortIdOf(task.id)}`;
}

export function trustCommand({ task, script }: TaskScript): string {
  return `verdikt script trust ${script} --task ${shortIdOf(task.id)}`;
}

export function scriptText(run: ScriptRun, named: TaskScript): string {
  const { state, file, repoName, worktree, port } = run;
  const { question } = state;
  return [
    details([
      ["script", run.script],
      ["file", file],
      ["task", named.task.title],
      ["repo", repoName],
      ["folder", worktree],
      ["state", state.status],
      ["port", port],
    ]),
    ...(question === null
      ? []
      : [
          `It waits to be trusted: ${trustCommand(named)}\n\n${question.content.trimEnd()}`,
        ]),
    ...(run.lines.length === 0 ? [] : [logText(run, endOf(state))]),
    ...(state.status === "absent"
      ? [
          `Verdikt found no such file when it last looked. To look again: ${nextOf(named, state)}`,
        ]
      : []),
  ].join("\n\n");
}

async function* pieces(
  changes: AsyncIterable<ScriptRunChange>,
): AsyncGenerator<CommandOutput> {
  let isFirst = true;
  for await (const change of changes) {
    const { state, lines, dropped } = change;
    const end = state === null ? null : endOf(state);
    if (lines.length > 0 || end !== null) {
      yield {
        data: change,
        text: logText({ lines, dropped: isFirst ? dropped : 0 }, end),
        verbatim: true,
        ...(state === null ? {} : { exit: exitOf(state) }),
      };
    }
    isFirst = false;
  }
}

export class TaskScripts {
  public constructor(private readonly at: RunnerPlace) {}

  public async named(word: string, shared: SharedGiven): Promise<TaskScript> {
    const script = SCRIPTS.find((name) => name === word);
    if (script === undefined) {
      throw mistyped(
        `A task has two scripts: ${SCRIPTS.join(" and ")}.`,
        "verdikt help script",
      );
    }
    const { names } = this.at;
    const task =
      shared.task === null
        ? await names.own("task")
        : await names.find("task", shared.task);
    return { task, script };
  }

  public read({ task, script }: TaskScript): Promise<ScriptRun> {
    return this.at.host.script.get({ taskId: task.id, script });
  }

  public async follow(
    { task, script }: TaskScript,
    after = 0,
  ): Promise<AsyncGenerator<CommandOutput>> {
    return pieces(
      await this.at.host.script.watchRun(
        { taskId: task.id, script, after },
        { signal: this.at.signal },
      ),
    );
  }

  public async ended(named: TaskScript): Promise<CommandOutput> {
    const changes = await this.at.host.script.watchRun(
      { taskId: named.task.id, script: named.script, after: 0 },
      { signal: this.at.signal },
    );
    for await (const { state } of changes) {
      if (state !== null && !PLAYING.has(state.status)) {
        break;
      }
    }
    return this.told(await this.read(named), named);
  }

  public told(run: ScriptRun, named: TaskScript): CommandOutput {
    const { state } = run;
    return {
      data: run,
      text: [
        logText(run, endOf(state)),
        ...(state.status === "waiting" ? [`Next: ${trustCommand(named)}`] : []),
      ].join("\n"),
      exit: PLAYING.has(state.status)
        ? COMMAND_EXIT.stillWorking
        : exitOf(state),
    };
  }
}
