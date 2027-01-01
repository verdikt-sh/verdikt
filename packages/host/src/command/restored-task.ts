import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import type {
  CommandOutput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type {
  RestoredTask,
  RestoreFailureCause,
  RestoreOutcome,
} from "@repo/sdk";

export interface Restoring {
  readonly restored: RestoredTask;
  readonly wait: boolean;
  readonly back: (short: string) => string;
}

interface Ended {
  readonly outcome: RestoreOutcome;
  readonly cause: RestoreFailureCause | null;
}

const FLOW_NOT_BACK = "flow-not-back" satisfies RestoreFailureCause;

function endedText(
  { restored: { task }, back }: Restoring,
  { outcome, cause }: Ended,
): string {
  const short = shortIdOf(task.id);
  const title = quoted(task.title);
  if (outcome.outcome === "failed" && cause === FLOW_NOT_BACK) {
    return `${title} (${short}) is back, but its flow could not come back. What it kept is still there. See: verdikt task show ${short}`;
  }
  if (outcome.outcome === "failed") {
    return `${title} (${short}) is back, but its ${outcome.step ?? "worktree"} could not be restored${cause === null ? "" : ` (${cause})`}. See: verdikt task show ${short}`;
  }
  const conflict =
    outcome.conflict === null
      ? []
      : [
          `These files hold conflicts between what was kept and the branch: ${outcome.conflict.paths.join(", ")}.`,
        ];
  const lost =
    outcome.lostDocuments.length === 0
      ? []
      : [
          `These documents were only on the server, which no longer has them: ${outcome.lostDocuments.join(", ")}.`,
        ];
  return [
    `Restored ${title} (${short})${outcome.path === null ? "" : ` in ${outcome.path}`}. ${back(short)}`,
    ...conflict,
    ...lost,
  ].join("\n");
}

export async function restoredTask(
  { host }: RunnerPlace,
  restoring: Restoring,
): Promise<CommandOutput> {
  const { restored, wait, back } = restoring;
  const { id: taskId, title } = restored.task;
  if (!wait) {
    const short = shortIdOf(taskId);
    return {
      data: restored,
      text: `Restored ${quoted(title)} (${short}), its worktree is being made again. ${back(short)}`,
    };
  }
  const outcome = await host.task.restoreSettled({ taskId });
  const { run } = await host.task.restoreRun({ taskId });
  const cause = run?.failure?.cause ?? null;
  return {
    data: { ...restored, outcome, cause },
    text: endedText(restoring, { outcome, cause }),
    exit:
      outcome.outcome === "failed" ? COMMAND_EXIT.refused : COMMAND_EXIT.done,
  };
}
