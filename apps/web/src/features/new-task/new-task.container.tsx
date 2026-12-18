import { useNavigate } from "@tanstack/react-router";

import { useAgentLaunchBlock } from "~/api/claude-code.queries";
import { useCreateTask } from "~/api/task.mutations";
import { PageHeader } from "~/components/app-shell/page";
import { NewTaskUnavailable } from "~/features/new-task/components/new-task-unavailable";
import { PromptBlock } from "~/features/new-task/components/prompt-block";
import { PromptStage } from "~/features/new-task/components/prompt-stage";
import { useComposer } from "~/features/new-task/hooks/use-composer";
import { useSessionArrival } from "~/features/new-task/hooks/use-session-arrival";
import { startsAFlow } from "~/features/new-task/lib/skill-tokens";
import { useDraft, useDraftActions } from "~/features/new-task/stores/draft";
import { pathOfFile } from "~/lib/dropped-file";
import { notify } from "~/lib/notify";

export function NewTaskContainer() {
  const agentLaunchBlock = useAgentLaunchBlock();
  return agentLaunchBlock === null ? (
    <NewTaskForm />
  ) : (
    <NewTaskUnavailable reason={agentLaunchBlock} />
  );
}

function NewTaskForm() {
  const navigate = useNavigate();
  const { arrive, dialog } = useSessionArrival();
  const createTask = useCreateTask();
  const prompt = useDraft();
  const draft = useDraftActions();
  const composer = useComposer({
    prompt,
    onLaunch: (start) => {
      draft.clear();
      arrive({
        at: { taskId: start.id, sessionId: start.session.id },
        flow: startsAFlow(start.prompt, composer.flows.flows)
          ? {
              repoId: start.repoId,
              prompt: start.prompt,
              model: start.session.model,
              effort: start.session.effort,
              permissionMode: start.session.permissionMode,
              fastMode: start.session.fastMode,
            }
          : null,
        send: async () => createTask.mutateAsync(start),
        refused: {
          code: "TASK.NOT_CREATED",
          restore: () => {
            draft.restore(prompt);
          },
          back: () => {
            void navigate({ to: "/new-task", replace: true });
          },
        },
      });
    },
    onClose: () => {
      void navigate({ to: "/" });
    },
  });

  return (
    <PromptStage
      header={<PageHeader scale="prompt" title="What are we working on?" />}
    >
      <PromptBlock
        prompt={prompt}
        onPromptChange={draft.change}
        skills={composer.skills.skills}
        flows={composer.flows.flows}
        onSkillListOpen={() => {
          composer.skills.reread();
          composer.flows.reread();
        }}
        pathOfFile={pathOfFile}
        onNoPath={() => {
          notify("DROP.NO_PATH");
        }}
        canLaunch={composer.canLaunch}
        onLaunch={composer.launch}
        menus={composer.menus}
      />
      {composer.note}
      {dialog}
    </PromptStage>
  );
}
