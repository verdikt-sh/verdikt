import { setTimeout as pause } from "node:timers/promises";

import {
  COMMAND_EXIT,
  type CommandExit,
} from "@repo/host/command/command-exit";
import type {
  CommandOutput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  needOf,
  type RunNow,
  RunReading,
  runLine,
} from "@repo/host/command/run-reading";
import type { StepsOfRun, StepTarget } from "@repo/sdk";
import { TASK_RUNS_AT_MOST } from "@repo/sdk/task-title";

const LOOK_AGAIN_MS = 2000;

function exitOf(now: RunNow): CommandExit | null {
  const { run } = now;
  if (run.status === "success") {
    return COMMAND_EXIT.done;
  }
  const isBroken =
    run.stop?.kind === "failed" ||
    ["failed", "canceled", "interrupted"].includes(run.status);
  if (isBroken) {
    return COMMAND_EXIT.refused;
  }
  return needOf(now) === null ? null : COMMAND_EXIT.personNeeded;
}

function endOf(now: RunNow): CommandOutput | null {
  const exit = exitOf(now);
  return exit === null ? null : { data: now, text: runLine(now), exit };
}

export interface BegunRun {
  readonly runId: string;
  readonly inputs: StepsOfRun["inputs"];
}

export class RunFollowing {
  private readonly reading: RunReading;

  public constructor(
    private readonly at: Pick<RunnerPlace, "host" | "signal">,
  ) {
    this.reading = new RunReading(at.host);
  }

  public async runIdOf(target: StepTarget): Promise<string | null> {
    if (target.kind === "step") {
      return target.runId;
    }
    const run = await this.at.host.flow.run({ sessionId: target.sessionId });
    return run?.runId ?? null;
  }

  public async begunBy({
    flowStep,
    sessionId,
  }: {
    flowStep: StepTarget | null;
    sessionId: string;
  }): Promise<BegunRun | null> {
    const runId = await this.runIdOf(
      flowStep ?? { kind: "session", sessionId },
    );
    if (runId === null) {
      return null;
    }
    const played = await this.at.host.flow.stepsOfRun({ runId });
    return { runId, inputs: played?.inputs ?? [] };
  }

  public async told(runId: string): Promise<CommandOutput> {
    const now = await this.reading.read(runId);
    return { data: now, text: runLine(now) };
  }

  public async settled(runId: string): Promise<CommandOutput> {
    const { host, signal } = this.at;
    const changes = await host.flow.watchRuns(undefined, { signal });
    const iterator = changes[Symbol.asyncIterator]();
    try {
      let coming = iterator.next();
      for (;;) {
        const now = await this.reading.begun(runId);
        const end = await this.endAt(runId, now);
        if (end !== null) {
          return end;
        }
        const moved = await Promise.race([
          coming,
          pause(LOOK_AGAIN_MS, null, { signal }),
        ]);
        if (moved?.done === true) {
          coming = Promise.withResolvers<never>().promise;
        } else if (moved !== null) {
          coming = iterator.next();
        }
      }
    } finally {
      iterator.return().catch(() => null);
    }
  }

  private async endAt(
    runId: string,
    now: RunNow | null,
  ): Promise<CommandOutput | null> {
    const end = now === null ? null : endOf(now);
    return now === null || end?.exit === COMMAND_EXIT.refused
      ? ((await this.stuck(runId)) ?? end)
      : end;
  }

  private async stuck(runId: string): Promise<CommandOutput | null> {
    const { host } = this.at;
    const broken = (await liveTasks(host))
      .filter(({ worktree }) => worktree.status === "failed")
      .map(({ id }) => id);
    if (broken.length === 0) {
      return null;
    }
    const { runs } = await host.flow.taskRuns({
      taskIds: broken.slice(0, TASK_RUNS_AT_MOST),
    });
    const run = runs.find((one) => one.runId === runId);
    return run === undefined
      ? null
      : {
          data: { run },
          text: `${quoted(run.flowName)} (${shortIdOf(runId)}) did not begin: the worktree of its task could not be made. Try again: verdikt task retry-worktree ${shortIdOf(run.taskId)}`,
          exit: COMMAND_EXIT.refused,
        };
  }
}
