import type { RestartCode } from "@repo/sdk/checkpoint";

import { useTaskRuns } from "~/api/flow.queries";
import { useRunCodes } from "~/api/run-code.queries";
import { RunningCommandNote } from "~/components/app-shell/running-command-note";
import { messageOf } from "~/lib/messages";
import { playedRunKeyOf, playedRunsOf } from "~/lib/played-run";

function branchWordsOf({
  created,
  isThere,
}: Pick<RestartCode, "created" | "isThere">): string {
  if (created) return "on a new branch, ";
  return isThere ? "still on " : "on its own branch, ";
}

function RunThere({ taskId }: { taskId: string }) {
  const runs = useTaskRuns([taskId]);
  const codes = useRunCodes(taskId).data?.runs ?? [];
  const there = codes.find(({ source }) => source === "worktree") ?? null;
  const key = there === null ? null : playedRunKeyOf(there);
  const run = playedRunsOf(runs, codes).find((one) => one.key === key);
  return run?.title ?? "The run in the worktree";
}

export function RestartCodeNote({
  taskId,
  code,
  loading,
  failed,
}: {
  taskId: string;
  code: RestartCode | null;
  loading: boolean;
  failed: boolean;
}) {
  if (loading) {
    return <div aria-hidden="true" className="min-h-24" />;
  }
  if (failed) {
    return (
      <>
        <p role="alert" className="text-destructive">
          {messageOf("RUN_CODE.RESTART_NOT_READ").text}
        </p>
        <RunningCommandNote taskId={taskId} />
      </>
    );
  }
  if (code === null) {
    return (
      <p className="text-muted-foreground">
        {messageOf("RUN_CODE.NOT_BEFORE_STEP").text}
      </p>
    );
  }
  if (code.blocked !== null) {
    return (
      <p role="status" className="text-warning">
        {code.blocked}
      </p>
    );
  }
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="text-muted-foreground">
          The files go back to what they were{" "}
          {code.after === null ? "at the start" : `after ${code.after}`},{" "}
          {branchWordsOf(code)}
          <span className="font-mono wrap-anywhere">{code.branch}</span>.{" "}
          {messageOf("RUN_CODE.IGNORED_STAY").text}
        </p>
        <p className="text-muted-foreground">
          {code.isThere ? (
            "What the run did so far"
          ) : (
            <RunThere taskId={taskId} />
          )}{" "}
          is kept as it is now, your own changes included. Find it under Runs,
          on the task page.
        </p>
      </div>
      <RunningCommandNote taskId={taskId} />
    </>
  );
}
