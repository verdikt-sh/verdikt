import { failureOf } from "@repo/host/command/command-failure";
import { doneText } from "@repo/host/command/command-output";
import {
  type CallAnswer,
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { shellWord, table } from "@repo/host/command/command-text";
import { NEEDS_OWN_TASK, ownTaskLine } from "@repo/host/command/launch-check";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  againCodeSaid,
  foregroundNote,
} from "@repo/host/command/run-code-return";
import { RunFollowing } from "@repo/host/command/run-following";
import { RunNames } from "@repo/host/command/run-names";
import { needOf, RunReading } from "@repo/host/command/run-reading";
import {
  refuseBlocked,
  reviewScripts,
  trustDetail,
  trustGiven,
  trustReviewed,
  untrusted,
  waitsForTrust,
} from "@repo/host/command/script-review";
import { answeredStart, waysAround } from "@repo/host/command/start-tools";
import { waitFor } from "@repo/host/command/started-work";
import {
  asksVariants,
  variantsAgain,
  variantsSaid,
} from "@repo/host/command/variant-again";
import type {
  PreparedStart,
  RunAgainInput,
  RunAgainView,
  StepTarget,
} from "@repo/sdk";

interface AgainIds {
  readonly taskId: string;
  readonly runId: string | null;
}

const OVER: ReadonlySet<string> = new Set(["success", "failed", "canceled"]);
const NOT_STARTED = "The flow could not run again.";

const REASONS: Readonly<
  Record<RunAgainView["rows"][number]["reason"], string>
> = {
  unchanged: "unchanged",
  skipped: "it was skipped and stays so",
  changed: "it changed",
  input: "one of its inputs changed",
  new: "it is new",
  unfinished: "it had not finished",
  conversation: "it needs its conversation",
  after: "it comes after one that plays",
};

function versionOf({
  local,
  modified,
}: {
  local: boolean;
  modified: boolean;
}): RunAgainView["from"] {
  if (local && modified) {
    throw mistyped(
      "--local reads your repo and --modified the worktree of the task: give one.",
      "verdikt help run again",
    );
  }
  if (modified) {
    return "worktree";
  }
  return local ? "local" : "base";
}

function modifiedRefusal({ changed, unchanged }: RunAgainView): string | null {
  if (!changed) {
    return "The flow has not changed since this run.";
  }
  return unchanged ? "This run ended before the steps that changed." : null;
}

function refusalOf(view: RunAgainView): string | null {
  if (view.refused !== null) {
    return view.refused;
  }
  if (view.flowGone) {
    return "The flow is gone.";
  }
  if (view.from === "worktree") {
    return modifiedRefusal(view);
  }
  return view.unchanged
    ? "Nothing changed since: every step is kept. To play them all the same, restart the run from its first step."
    : null;
}

function previewOf(
  { rows, number, ab, code }: RunAgainView,
  said: readonly string[],
): string {
  return `${table(rows, {
    none: "No step.",
    columns: [
      { head: "step", cell: ({ stepId }) => stepId },
      { head: "would", cell: ({ kept }) => (kept ? "keep" : "play") },
      { head: "because", cell: ({ reason }) => REASONS[reason] },
    ],
  })}${ab === null ? "" : `\n\n${variantsSaid(ab)}`}\n\n${[`It would be the run ${String(number)}. ${againCodeSaid(code)}`, ...said, "Nothing was done."].join("\n")}`;
}

function labelsSaid({ otherLabels }: RunAgainView): string[] {
  return otherLabels.map(
    ({ key, own, task }) =>
      `${key} is ${task ?? ""}, the value of the task, instead of ${own ?? ""}.`,
  );
}

function targetIn(answers: readonly CallAnswer[]): StepTarget | null {
  return (
    answers.flatMap((answer) =>
      isAnswerOf("flow.runAgain", answer) ? [answer.output.target] : [],
    )[0] ?? null
  );
}

export class RunAgainRunner implements CommandRunner<"run again"> {
  private async refuseOpen(
    { host }: RunnerPlace,
    runId: string,
  ): Promise<void> {
    const now = await new RunReading(host).begun(runId);
    if (now === null || OVER.has(now.run.status)) {
      return;
    }
    throw new CommandRefusal({
      code: "COMMAND.NOT_POSSIBLE_NOW",
      message: `This run is not over: only a run that is over can play again.`,
      help:
        needOf(now)?.command ?? `verdikt run show ${shortIdOf(runId)} --wait`,
    });
  }

  private async prepared(
    { host }: RunnerPlace,
    { input, view }: { input: RunAgainInput; view: RunAgainView },
  ): Promise<PreparedStart> {
    try {
      return await host.flow.prepareAgain(input);
    } catch (error) {
      const { code, message } = failureOf(error);
      if (code !== NEEDS_OWN_TASK) {
        throw error;
      }
      const { newTask } = view;
      const { repos } = await host.repo.list();
      const repo = repos.find(({ id }) => id === newTask.repoId) ?? null;
      throw new CommandRefusal({
        code,
        message,
        help: ownTaskLine({
          repo,
          input: {
            ...newTask,
            inputs: {
              ...newTask.inputs,
              ...Object.fromEntries(newTask.secrets.map((name) => [name, ""])),
            },
          },
          secrets: new Set(newTask.secrets),
        }),
      });
    }
  }

  public async plan({
    words,
    options,
    shared,
    line,
    at,
  }: RunnerInput<"run again">): Promise<CommandPlan> {
    const { host } = at;
    const run = await new RunNames(at).run(words.run, shared);
    await this.refuseOpen(at, run.id);
    const from = versionOf(options);
    const view = await host.flow.runAgainView({ runId: run.id, from });
    const withVariants = asksVariants(options);
    const refusal = refusalOf(
      withVariants ? { ...view, unchanged: false } : view,
    );
    if (refusal !== null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_POSSIBLE_NOW",
        message: `${NOT_STARTED} ${refusal}`,
        help: view.unchanged
          ? `verdikt run restart ${shellWord(view.rows[0]?.stepId ?? "<step>")} --run ${shortIdOf(run.id)}`
          : `verdikt run show ${shortIdOf(run.id)}`,
      });
    }
    const blocked = view.code?.blocked ?? null;
    if (blocked !== null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_POSSIBLE_NOW",
        message: `${NOT_STARTED} ${blocked}`,
        help: `verdikt run show ${shortIdOf(run.id)}`,
      });
    }
    const ab = withVariants ? variantsAgain(view.ab, options) : null;
    const input = { runId: run.id, from, ab } as const;
    const check = await this.prepared(at, { input, view });
    refuseBlocked(check, NOT_STARTED);
    const { permissionMode } = check;
    const { answers: tools, left } = answeredStart(check, {
      options,
      help: "verdikt help run again",
    });
    const waits = waitsForTrust(left);
    const grants = permissionMode === null ? [] : [permissionMode];
    const about = { title: view.flowName, id: run.id, grants };
    if (waits && !options.trust) {
      throw untrusted(left, {
        help: [
          `verdikt run again ${shortIdOf(run.id)}`,
          ...(options.local ? ["--local"] : []),
          ...(options.modified ? ["--modified"] : []),
          "--trust",
        ].join(" "),
        ways: check.tools?.canLeaveOut === false ? [] : waysAround(left),
      });
    }
    reviewScripts(at, trustReviewed(left));
    const said = [
      ...labelsSaid(view),
      ...(await foregroundNote(at, view.taskId)),
    ];
    const following = new RunFollowing(at);
    let ids: AgainIds = { taskId: view.taskId, runId: null };
    return {
      kind: "do",
      preview: previewOf(view, said),
      lookAgain: () =>
        ids.runId === null
          ? `verdikt run list --task ${shortIdOf(ids.taskId)}`
          : waitFor(ids.runId),
      started: () => ids,
      calls: [
        ...(waits
          ? [
              planned("flow.trustAgain", {
                input: { ...input, ...trustGiven(left) },
                about: {
                  ...about,
                  detail: trustDetail(left),
                  reviewed: left,
                },
              }),
            ]
          : []),
        planned("flow.runAgain", { input: { ...input, ...tools }, about }),
      ],
      after: async (answers, { waits: isWaited }) => {
        const target = targetIn(answers);
        const newId = target === null ? null : await following.runIdOf(target);
        if (newId === null) {
          throw new CommandRefusal({
            code: "COMMAND.NOT_POSSIBLE_NOW",
            message: NOT_STARTED,
            help: `verdikt run show ${shortIdOf(run.id)}`,
          });
        }
        ids = { ...ids, runId: newId };
        if (isWaited) {
          const end = await following.settled(newId);
          return { ...end, text: [...labelsSaid(view), end.text].join("\n") };
        }
        const again = planned("flow.runAgain", {
          input: { ...input, ...tools },
          about: { title: view.flowName, id: newId },
        });
        return {
          data: { runId: newId, target },
          text: [doneText(line.entry, [again]), ...said].join("\n"),
        };
      },
    };
  }
}
