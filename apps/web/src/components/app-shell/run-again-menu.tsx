import type { FlowRun, RunAgainInput, RunAgainView } from "@repo/sdk";

import { useRunAgainView, useTaskRuns } from "~/api/flow.queries";
import { ModifiedAgainItem } from "~/components/app-shell/modified-again-item";
import { RunAbAgainDialog } from "~/components/app-shell/run-ab-again-dialog";
import { RunAgainDialog } from "~/components/app-shell/run-again-dialog";
import { DropdownMenuItem } from "~/components/ui/dropdown-menu";

export function RunAgainItems({
  runId,
  onPick,
}: {
  runId: string;
  onPick: (kind: "ab" | "modified") => void;
}) {
  const { view } = useRunAgainView(runId, null);
  return (
    <>
      {view?.ab ? (
        <DropdownMenuItem
          onSelect={() => {
            onPick("ab");
          }}
        >
          Run another A/B…
        </DropdownMenuItem>
      ) : null}
      <ModifiedAgainItem
        menu="dropdown"
        runId={runId}
        onPick={() => {
          onPick("modified");
        }}
      />
    </>
  );
}

export function RunAgainDialogs({
  taskId,
  run,
  kind,
  starting,
  onStart,
  onClose,
}: {
  taskId: string;
  run: Pick<FlowRun, "runId" | "flowName">;
  kind: "ab" | "modified";
  starting: boolean;
  onStart: (input: RunAgainInput, view: RunAgainView) => void;
  onClose: () => void;
}) {
  const runs = useTaskRuns([taskId]);
  const earlier = runs.find(({ runId }) => runId === run.runId)?.number;
  if (earlier === undefined) return null;
  return kind === "ab" ? (
    <RunAbAgainDialog
      runId={run.runId}
      flowName={run.flowName}
      earlier={earlier}
      starting={starting}
      onStart={(view, chosen) => {
        onStart({ runId: run.runId, ...chosen }, view);
      }}
      onClose={onClose}
    />
  ) : (
    <RunAgainDialog
      runId={run.runId}
      earlier={earlier}
      starting={starting}
      onStart={(view) => {
        onStart({ runId: run.runId, from: "worktree", ab: null }, view);
      }}
      onClose={onClose}
    />
  );
}
