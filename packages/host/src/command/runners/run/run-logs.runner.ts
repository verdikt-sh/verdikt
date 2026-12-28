import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { RunNames } from "@repo/host/command/run-names";

interface PlayedAt {
  readonly step: string | null;
  readonly round: number | null;
}

const NOT_PLAYED: PlayedAt = { step: null, round: null };

export class RunLogsRunner implements CommandRunner<"run logs"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"run logs">): Promise<CommandPlan> {
    const { id: runId } = await new RunNames(at).run(words.run, shared);
    const [played, { runs }] = await Promise.all([
      at.host.flow.stepsOfRun({ runId }),
      at.host.script.runs({ runId }),
    ]);
    const plays = new Map(
      (played?.steps ?? []).flatMap(({ id, stepRuns }) =>
        stepRuns.map(({ seq, item, round }): [number, PlayedAt] => [
          seq,
          {
            step: item === null ? id : `${id}/${item.label}`,
            round: round + 1,
          },
        ]),
      ),
    );
    const rows = runs.map((run) => ({
      ...NOT_PLAYED,
      ...plays.get(run.seq),
      ...run,
    }));
    return show(
      { runs: rows },
      table(rows, {
        none: "This run played no script.",
        columns: [
          { head: "step", cell: ({ step }) => step },
          { head: "round", cell: ({ round }) => round },
          { head: "attempt", cell: ({ attempt }) => attempt },
          {
            head: "ended",
            cell: ({ ending, exitCode, endedAt }) =>
              endedAt === null
                ? "still runs"
                : (ending ?? `exit ${String(exitCode ?? 0)}`),
          },
          { head: "exit", cell: ({ exitCode }) => exitCode },
          { head: "started", cell: ({ startedAt }) => startedAt },
        ],
      }),
    );
  }
}
