import {
  type CommandPlan,
  type CommandRunner,
  type OutputAt,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted, table } from "@repo/host/command/command-text";
import { runsOfTasks } from "@repo/host/command/live-tasks";
import { type NamedObject, shortIdOf } from "@repo/host/command/object-names";
import { type ComparedCode, readRunCode } from "@repo/host/command/run-code";
import type { PlayedRun, RunCodeAt } from "@repo/sdk/checkpoint";

type Counts = OutputAt<"checkpoint.runCodeCounts">["runs"][number];

interface CodeRow extends RunCodeAt {
  readonly flowName: string;
  readonly number: number;
  readonly counts: Counts | null;
}

const CHANGES = { A: "added", M: "changed", D: "deleted" } as const;

const SOURCES = {
  worktree: "in the worktree",
  checkpoint: "kept",
} as const;

function isSame(one: PlayedRun, other: PlayedRun): boolean {
  return one.runId === other.runId && one.beforeRestart === other.beforeRestart;
}

function codeText({
  code: { files, documents },
  said,
  since,
  words,
}: ComparedCode): string {
  const [first] = files;
  return [
    `What ${said} changed since ${since}:`,
    table(files, {
      none: "No file.",
      columns: [
        { head: "file", cell: ({ path }) => path },
        { head: "change", cell: ({ change }) => CHANGES[change] },
        { head: "added", cell: (file) => file.added },
        { head: "removed", cell: (file) => file.removed },
        { head: "committed", cell: ({ committed }) => committed },
      ],
    }),
    ...(documents.length === 0
      ? []
      : [
          table(documents, {
            none: "",
            columns: [
              { head: "document", cell: ({ name }) => name },
              { head: "on disk", cell: ({ onDisk }) => onDisk },
            ],
          }),
        ]),
    ...(first === undefined ? [] : [`Next: verdikt run diff ${words} <file>`]),
  ].join("\n\n");
}

export class RunCodeRunner implements CommandRunner<"run code"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"run code">): Promise<CommandPlan> {
    const word = words.run ?? shared.run;
    if (word !== null) {
      const { compared } = await readRunCode(at, {
        word,
        options,
        shared,
      });
      return show(compared.code, codeText(compared));
    }
    const task =
      shared.task === null
        ? await at.names.own("task")
        : await at.names.find("task", shared.task);
    if (Object.values(options).some((given) => given !== null)) {
      throw mistyped(
        "Say which run.",
        `verdikt run code --task ${shortIdOf(task.id)}`,
      );
    }
    return this.ofTask(at, task);
  }

  private async ofTask(
    { host }: RunnerPlace,
    { id: taskId, title }: NamedObject,
  ): Promise<CommandPlan> {
    const [codes, counted, runs] = await Promise.all([
      host.checkpoint.runCodes({ taskId }),
      host.checkpoint.runCodeCounts({ taskId }),
      runsOfTasks(host, [taskId]),
    ]);
    if (codes === null) {
      throw new CommandRefusal({
        code: "COMMAND.NO_WORKTREE",
        message: `${quoted(title)} has no worktree here, so the code of its runs cannot be read.`,
        help: `verdikt task show ${shortIdOf(taskId)}`,
      });
    }
    const rows = codes.runs.flatMap((code): CodeRow[] => {
      const run = runs.find(({ runId }) => runId === code.runId);
      return run === undefined
        ? []
        : [
            {
              ...code,
              flowName: run.flowName,
              number: run.number,
              counts: counted.runs.find((one) => isSame(one, code)) ?? null,
            },
          ];
    });
    const runIds = runs.map(({ runId }) => runId);
    return show(
      { runs: rows },
      table(rows, {
        none: "No run in this task.",
        columns: [
          { head: "id", cell: ({ runId }) => shortIdOf(runId, runIds) },
          { head: "flow", cell: ({ flowName }) => flowName },
          { head: "number", cell: ({ number }) => number },
          ...(rows.some(({ beforeRestart }) => beforeRestart !== null)
            ? [
                {
                  head: "before restart",
                  cell: ({ beforeRestart }: CodeRow) => beforeRestart,
                },
              ]
            : []),
          { head: "branch", cell: ({ branch }) => branch },
          {
            head: "code",
            cell: ({ source }) =>
              source === null ? "not kept" : SOURCES[source],
          },
          { head: "files", cell: ({ counts }) => counts?.files ?? null },
          { head: "added", cell: ({ counts }) => counts?.added ?? null },
          { head: "removed", cell: ({ counts }) => counts?.removed ?? null },
          {
            head: "uncommitted",
            cell: ({ counts }) => counts?.uncommitted ?? null,
          },
          {
            head: "documents",
            cell: ({ counts }) => counts?.documents ?? null,
          },
        ],
      }),
    );
  }
}
