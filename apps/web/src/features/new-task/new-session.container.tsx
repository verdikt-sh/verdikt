import type { Effort, Repo, Task } from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { useNavigate, useParams } from "@tanstack/react-router";
import { Power } from "lucide-react";
import { useState } from "react";

import {
  useAgentLaunchBlock,
  useClaudeModels,
} from "~/api/claude-code.queries";
import { useFlows, useTaskRuns } from "~/api/flow.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { useRepos } from "~/api/repo.queries";
import { useCreateSession } from "~/api/session.mutations";
import { useSkills } from "~/api/skill.queries";
import { useTaskList } from "~/api/task.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { NotFound } from "~/components/app-shell/not-found";
import { HeaderTitle, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { WorkTitle } from "~/components/work-title";
import { FlowVersion } from "~/features/new-task/components/flow-version";
import { ModelNotOffered } from "~/features/new-task/components/model-not-offered";
import { NewTaskUnavailable } from "~/features/new-task/components/new-task-unavailable";
import { PreferenceMenus } from "~/features/new-task/components/preference-menus";
import { PromptBlock } from "~/features/new-task/components/prompt-block";
import { PromptStage } from "~/features/new-task/components/prompt-stage";
import { useFlowVersion } from "~/features/new-task/hooks/use-flow-version";
import { useSessionArrival } from "~/features/new-task/hooks/use-session-arrival";
import {
  isTooLong,
  placeholderOf,
  PREFERENCES_LOAD,
  retryOf,
  TOO_LONG,
  typedIn,
} from "~/features/new-task/lib/composer";
import { mayStartAFlow } from "~/features/new-task/lib/skill-tokens";
import {
  useSessionDraft,
  useSessionDraftActions,
} from "~/features/new-task/stores/session-drafts";
import { useClose } from "~/hooks/use-close";
import { useConfirm } from "~/hooks/use-confirm";
import { startChoiceOf, withEffort } from "~/lib/choices";
import { pathOfFile } from "~/lib/dropped-file";
import { MESSAGES } from "~/lib/messages";
import { newSessionLabel, startsStandalone } from "~/lib/new-session-label";
import { notify, notifySaveRefused } from "~/lib/notify";

const PROMPT_PLACEHOLDER = "What should this session do?";

const LAUNCH_SCRIPT = "{script}";

function repoOf(task: Task | null, repos: readonly Repo[]): Repo | null {
  return task === null
    ? null
    : (repos.find((repo) => repo.name === task.repoName) ?? null);
}

export function NewSessionContainer() {
  const agentLaunchBlock = useAgentLaunchBlock();
  return agentLaunchBlock === null ? (
    <NewSessionForm />
  ) : (
    <NewTaskUnavailable reason={agentLaunchBlock} />
  );
}

function NewSessionForm() {
  const taskId = useParams({
    from: "/_app/tasks/$taskId/new-session",
    select: (params) => params.taskId,
  });
  const navigate = useNavigate();
  const { arrive, dialog } = useSessionArrival();
  const taskList = useTaskList();
  const task =
    taskList.data?.tasks.find((candidate) => candidate.id === taskId) ?? null;
  const standalone = startsStandalone(useTaskRuns([taskId]));
  const repos = useRepos();
  const repo = repoOf(task, repos.data?.repos ?? []);
  const preferences = usePreferences();
  const models = useClaudeModels();
  const choose = useSavePreference(notifySaveRefused);
  const createSession = useCreateSession();
  const prompt = useSessionDraft(taskId);
  const draft = useSessionDraftActions();
  const skills = useSkills(repo?.id ?? null);
  const flows = useFlows(repo?.id ?? null);
  const version = useFlowVersion(prompt, flows.flows);
  const tooLong = isTooLong(prompt);
  const choices = preferences.data;
  const [effort, setEffort] = useState<Effort | null>(null);
  const choice = startChoiceOf(
    withEffort(preferences.data, effort),
    models.data,
  );
  const canCreate =
    prompt.trim() !== "" &&
    !tooLong &&
    task !== null &&
    choice?.offered === true;

  const create = (): void => {
    if (!canCreate) {
      return;
    }
    const sessionId = createUuidV7();
    draft.clear(taskId);
    const started = {
      model: choice.model,
      effort: choice.effort,
      permissionMode: choice.permissionMode,
      fastMode: choice.fastMode,
    };
    arrive({
      at: { taskId, sessionId },
      flow:
        repo !== null && mayStartAFlow(prompt, flows)
          ? {
              repoId: repo.id,
              prompt,
              inputs: null,
              from: version.from,
              taskId,
              ...started,
            }
          : null,
      send: async () =>
        createSession.mutateAsync({
          id: sessionId,
          taskId,
          prompt,
          from: version.from,
          ...started,
        }),
      refused: {
        code: "SESSION.NOT_CREATED",
        restore: () => {
          draft.restore(taskId, prompt);
        },
        back: () => {
          void navigate({
            to: "/tasks/$taskId/new-session",
            params: { taskId },
            replace: true,
          });
        },
      },
    });
  };

  useConfirm(create, canCreate);
  useClose((event) => {
    if (!typedIn(event)) {
      void navigate({ to: "/tasks/$taskId", params: { taskId } });
    }
  });

  if (taskList.data === undefined) {
    return taskList.isError ? (
      <main className="flex flex-1 items-center justify-center p-6">
        <p className="text-body-muted">{MESSAGES["TASKS.NOT_LOADED"].text}</p>
      </main>
    ) : (
      <LoadingIndicator />
    );
  }
  if (task === null) {
    return <NotFound />;
  }

  return (
    <>
      <HeaderPortal slot="title">
        <span className="flex min-w-0 items-center gap-1.5">
          <WorkTitle taskId={task.id} title={task.title} tone="muted" />
          <span
            aria-hidden="true"
            className="shrink-0 text-intro-muted text-muted-foreground/50"
          >
            /
          </span>
          <HeaderTitle tone="current">
            {newSessionLabel(standalone)}
          </HeaderTitle>
        </span>
      </HeaderPortal>
      <PromptStage
        header={
          <PageHeader
            scale="prompt"
            title={newSessionLabel(standalone)}
            description={
              <>
                in <span className="text-foreground">{task.title}</span>
              </>
            }
          />
        }
      >
        <PromptBlock
          prompt={prompt}
          onPromptChange={(text) => {
            draft.change(taskId, text);
          }}
          placeholder={PROMPT_PLACEHOLDER}
          skills={skills.skills}
          flows={flows.flows}
          onSkillListOpen={() => {
            skills.reread();
            flows.reread();
          }}
          pathOfFile={pathOfFile}
          onNoPath={() => {
            notify("DROP.NO_PATH");
          }}
          canLaunch={canCreate}
          onLaunch={create}
          menus={
            <PreferenceMenus
              preferences={choices ?? null}
              effort={effort}
              onEffort={setEffort}
              models={models.data?.models}
              placeholder={placeholderOf(preferences, PREFERENCES_LOAD)}
              extras={retryOf(preferences, PREFERENCES_LOAD.failed)}
              modelExtras={retryOf(models, "MODELS.NOT_LOADED")}
              onChoose={choose}
            />
          }
        />
        <FlowVersion version={version} />
        {choice?.offered === false ? (
          <ModelNotOffered />
        ) : (
          <SessionNote task={task} tooLong={tooLong} standalone={standalone} />
        )}
        {dialog}
      </PromptStage>
    </>
  );
}

function SessionNote({
  task,
  tooLong,
  standalone,
}: {
  task: Task;
  tooLong: boolean;
  standalone: boolean;
}) {
  if (tooLong) {
    return (
      <p role="alert" className="mt-3 text-center text-note-muted">
        {TOO_LONG.text} {TOO_LONG.detail}
      </p>
    );
  }
  if (task.state === "off") {
    const [before, after] =
      MESSAGES["SESSION.TASK_OFF"].text.split(LAUNCH_SCRIPT);
    return (
      <p className="mt-3 flex items-center justify-center gap-1.5 text-prompt-note-muted">
        <Power aria-hidden="true" className="size-3.5" />
        {before}
        <span className="font-mono text-note-muted">launch</span>
        {after}
      </p>
    );
  }
  const where =
    task.worktree.kind === "checkout"
      ? "Runs in your checkout"
      : standalone
        ? "Runs in the worktree of the task"
        : "Runs in the task's worktree";
  return (
    <p className="mt-3 text-center text-note-muted">
      {where}
      {standalone ? ", outside the flow." : ", next to its other sessions."}
    </p>
  );
}
