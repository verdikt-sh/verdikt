import { wholeNumber } from "@repo/host/command/amounts";
import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import type { SharedGiven } from "@repo/host/command/command-words";
import { runsOfTasks, liveTasks } from "@repo/host/command/live-tasks";
import { type NamedObject, shortIdOf } from "@repo/host/command/object-names";
import { runGone } from "@repo/host/command/run-reading";
import type { PlayedRun } from "@repo/sdk/checkpoint";

export interface NamedStep {
  readonly runId: string;
  readonly seq: number;
  readonly title: string;
}

export interface StepPlaceOptions {
  readonly round?: string | null;
}

export interface StepPlace extends StepPlaceOptions {
  readonly shared: SharedGiven;
}

export interface NamedPlayedRun extends PlayedRun {
  readonly taskId: string;
  readonly said: string;
}

export function playedRunSaid(
  { flowName, number }: { flowName: string; number: number },
  beforeRestart: number | null,
): string {
  const before =
    beforeRestart === null ? "" : `, before restart ${String(beforeRestart)}`;
  return `run ${String(number)} of ${quoted(flowName)}${before}`;
}

export function playedRunWords({ runId, beforeRestart }: PlayedRun): string {
  return beforeRestart === null
    ? shortIdOf(runId)
    : `${shortIdOf(runId)} --before-restart ${String(beforeRestart)}`;
}

export function comparedWords(
  run: PlayedRun,
  against: PlayedRun | null,
): string {
  if (against === null) {
    return playedRunWords(run);
  }
  return [
    playedRunWords(run),
    `--against ${shortIdOf(against.runId)}`,
    ...(against.beforeRestart === null
      ? []
      : [`--against-restart ${String(against.beforeRestart)}`]),
  ].join(" ");
}

export function restartOf(given: string | null, option: string): number | null {
  if (given === null) {
    return null;
  }
  const restart = wholeNumber(given);
  if (restart === null || restart === 0) {
    throw mistyped(
      `--${option} takes a number, from 1.`,
      "verdikt help run code",
    );
  }
  return restart;
}

function roundOf(given: string | null): number | null {
  if (given === null) {
    return null;
  }
  const round = wholeNumber(given);
  if (round === null || round === 0) {
    throw mistyped("--round takes a number, from 1.", "verdikt help step show");
  }
  return round;
}

export class RunNames {
  public constructor(private readonly at: RunnerPlace) {}

  public async run(
    word: string | null,
    shared: SharedGiven,
  ): Promise<NamedObject> {
    const { names } = this.at;
    const named = word ?? shared.run;
    if (named === null && shared.session !== null) {
      return this.ofSession((await names.find("session", shared.session)).id);
    }
    const task =
      shared.task === null ? null : await names.find("task", shared.task);
    return names.run(named, task?.id ?? null);
  }

  public async played(
    word: string,
    {
      beforeRestart,
      shared,
    }: { beforeRestart: number | null; shared: SharedGiven },
  ): Promise<NamedPlayedRun> {
    const { id } = await this.run(word, shared);
    const { host } = this.at;
    const tasks = await liveTasks(host);
    const runs = await runsOfTasks(
      host,
      tasks.map((task) => task.id),
    );
    const run = runs.find(({ runId }) => runId === id);
    if (run === undefined) {
      throw runGone();
    }
    return {
      taskId: run.taskId,
      runId: id,
      beforeRestart,
      said: playedRunSaid(run, beforeRestart),
    };
  }

  public async ofSession(sessionId: string): Promise<NamedObject> {
    const run = await this.at.host.flow.run({ sessionId });
    if (run === null) {
      throw new CommandRefusal({
        code: "COMMAND.NO_RUN",
        message: "This session plays no step of a flow.",
        help: "verdikt run list --all",
      });
    }
    return { id: run.runId, title: run.flowName };
  }

  public async step(
    word: string,
    { shared, round = null }: StepPlace,
  ): Promise<NamedStep> {
    const run = await this.run(null, shared);
    const step = await this.at.names.find("step", {
      word,
      scope: { runId: run.id, round: roundOf(round) },
    });
    return { runId: run.id, seq: Number(step.id), title: step.title };
  }

  public async session(shared: SharedGiven): Promise<NamedObject> {
    const { names } = this.at;
    return shared.session === null
      ? names.own("session")
      : names.find("session", shared.session);
  }
}
