import type { ScriptName } from "@repo/sdk";
import { useParams } from "@tanstack/react-router";

import { useTaskList } from "~/api/task.queries";
import { useScriptRun } from "~/features/task-work/api/script.queries";
import { ScriptTrustDialog } from "~/features/task-work/components/script-trust-dialog";
import { useScriptActions } from "~/features/task-work/hooks/use-script-actions";

const TEARDOWN: ScriptName = "teardown";

export function TeardownQuestionContainer() {
  const taskId = useParams({
    from: "/_app/tasks/$taskId/",
    select: (params) => params.taskId,
  });
  const taskList = useTaskList();
  const task = taskList.data?.tasks.find(
    (candidate) => candidate.id === taskId,
  );
  if (task?.state !== "off" || task.worktree.status !== "ready") {
    return null;
  }
  return <TeardownQuestion taskId={task.id} />;
}

function TeardownQuestion({ taskId }: { taskId: string }) {
  const teardown = useScriptRun({ taskId, script: TEARDOWN });
  const actions = useScriptActions(taskId, TEARDOWN);
  const run = teardown.data;
  const question = run?.state.status === "waiting" ? run.state.question : null;
  if (run === undefined || question === null || actions.answered !== null) {
    return null;
  }
  return (
    <ScriptTrustDialog
      run={run}
      question={question}
      onTrust={() => {
        actions.trust(question.fingerprint);
      }}
      onDecline={actions.decline}
    />
  );
}
