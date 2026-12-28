import type {
  AgentCapability,
  CreateSessionInput,
  Effort,
  Repo,
  SessionCreated,
} from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useState } from "react";

import { useAgentsNamed, useDefaultAgent } from "~/api/agent.queries";
import { useFlows } from "~/api/flow.queries";
import { AgentMenus } from "~/components/agent-menus/agent-menus";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle, PageHeader } from "~/components/app-shell/page";
import { WorkTitle } from "~/components/work-title";
import { FlowVersion } from "~/features/new-task/components/flow-version";
import { LabelQuestion } from "~/features/new-task/components/label-question";
import { LabelledInputs } from "~/features/new-task/components/labelled-inputs";
import { LaunchAccount } from "~/features/new-task/components/launch-account";
import { PromptBlock } from "~/features/new-task/components/prompt-block";
import { PromptStage } from "~/features/new-task/components/prompt-stage";
import { ComposerNote } from "~/features/new-task/components/session-note";
import { useAgentChoice } from "~/features/new-task/hooks/use-agent-choice";
import { useFlowInTask } from "~/features/new-task/hooks/use-flow-in-task";
import { useFlowVersion } from "~/features/new-task/hooks/use-flow-version";
import { useNewTaskInstead } from "~/features/new-task/hooks/use-new-task-instead";
import { usePromptSkills } from "~/features/new-task/hooks/use-prompt-skills";
import { useSessionArrival } from "~/features/new-task/hooks/use-session-arrival";
import { typedIn } from "~/features/new-task/lib/composer";
import {
  useSessionDraft,
  useSessionDraftActions,
} from "~/features/new-task/stores/session-drafts";
import { useCalledSkills } from "~/hooks/use-called-skills";
import { useClose } from "~/hooks/use-close";
import { useConfirm } from "~/hooks/use-confirm";
import { promptAgentOf } from "~/lib/agents";
import { pathOfFile } from "~/lib/dropped-file";
import { givenByName } from "~/lib/flow-in-task";
import type { Space } from "~/lib/in-space";
import { newSessionLabel } from "~/lib/new-session-label";
import { notify } from "~/lib/notify";
import { isTooLong } from "~/lib/prompt-limit";
import { flowStartOf, mayStartAFlow } from "~/lib/skill-tokens";

type SessionComposerProps = {
  taskId: string;
  space: Space;
  title: string;
  standalone: boolean;
  repo: Pick<Repo, "id"> | null;
  flowTaskId: string | null;
  newWorktree: boolean;
  needs: AgentCapability;
  repositoryMenu?: React.ReactNode;
  onRepositoryMissing?: (() => void) | null;
  note: React.ReactNode;
  send: (session: CreateSessionInput) => Promise<SessionCreated>;
};

const PROMPT_PLACEHOLDER = "What should this session do?";

const ignored = (): void => undefined;

export function SessionComposer({
  taskId,
  space,
  title,
  standalone,
  repo,
  flowTaskId,
  newWorktree,
  needs,
  repositoryMenu,
  onRepositoryMissing = null,
  note,
  send,
}: SessionComposerProps) {
  const navigate = useNavigate();
  const { arrive, dialog } = useSessionArrival();
  const prompt = useSessionDraft(taskId);
  const draft = useSessionDraftActions();
  const start = { startRef: null, taskId: flowTaskId };
  const flows = useFlows(repo?.id ?? null, start);
  const version = useFlowVersion(prompt, { flows: flows.flows, start });
  const tooLong = isTooLong(prompt);
  const [effort, setEffort] = useState<Effort | null>(null);
  const { skills, calling, chosen } = usePromptSkills(
    useAgentChoice(
      { effort, onEffort: setEffort },
      { needs, flowStart: repo === null ? "none" : flowStartOf(prompt, flows) },
    ),
    {
      repoId: repo?.id ?? null,
      start,
      prompt,
      onPrompt: (text) => {
        draft.change(taskId, text);
      },
    },
  );
  const agentsNamed = useAgentsNamed();
  const byDefault = useDefaultAgent();
  const { choice, problem, flowNote } = chosen;
  const agents = agentsNamed(version.flow?.agents ?? [chosen.id]);
  const called = useCalledSkills(repo?.id ?? null, {
    start,
    agent: promptAgentOf(agents, byDefault),
  });
  const canCreate =
    prompt.trim() !== "" &&
    !tooLong &&
    problem === null &&
    choice?.offered === true;

  const inTask = useFlowInTask(taskId, {
    prompt,
    flows,
    hostReadsTask: flowTaskId !== null,
  });
  const { asking, sent, labelled } = inTask;
  const [held, setHeld] = useState(false);
  const startNewTask = useNewTaskInstead(arrive);

  const clear = (): (() => void) => {
    draft.clear(taskId);
    const restoreInputs = inTask.clear();
    return () => {
      draft.restore(taskId, prompt);
      restoreInputs();
    };
  };
  const back = (): Promise<void> =>
    navigate({
      to: "/tasks/$taskId/new-session",
      params: { taskId },
      replace: true,
    });

  const create = (): void => {
    if (!canCreate) {
      return;
    }
    const sessionId = createUuidV7();
    const restore = clear();
    const started = {
      model: choice.model,
      effort: choice.effort,
      permissionMode: choice.permissionMode,
      fastMode: choice.fastMode,
    };
    arrive({
      space,
      agents,
      at: { taskId, sessionId },
      flowWaitsOn: "this-page",
      asks:
        repo !== null && (newWorktree || mayStartAFlow(prompt, flows))
          ? {
              repoId: repo.id,
              ...sent,
              from: version.from,
              agent: chosen.id,
              ...start,
              ...started,
            }
          : null,
      send: async (answers) =>
        send({
          id: sessionId,
          taskId,
          ...sent,
          from: version.from,
          ...answers,
          agent: chosen.id,
          ...started,
        }),
      refused: {
        code: "SESSION.NOT_CREATED",
        restore,
        back,
      },
    });
  };
  const createElsewhere = (): void => {
    const { flow, inOwnTask } = inTask;
    if (!canCreate || flow === null) {
      return;
    }
    const given = givenByName(flow, inOwnTask);
    const secrets = flow.inputs.filter(({ secret }) => secret);
    startNewTask({
      flow,
      repoId: repo?.id ?? null,
      taskId: flowTaskId,
      space,
      ...(secrets.length === 0
        ? { ...inOwnTask, secrets: null }
        : {
            prompt: flow.token,
            inputs: given,
            secrets: secrets
              .map(({ name }) => name)
              .filter((name) => (given[name] ?? "") !== ""),
          }),
      from: version.from,
      choice,
      agent: chosen.id,
      stepsAgent: null,
      agents,
      restore: clear(),
      onOpened: ignored,
      back,
    });
  };
  const launchOnceRead = (): void => {
    if (!canCreate) {
      return;
    }
    if (asking === "goes") {
      create();
      return;
    }
    if (asking === "failed") {
      flows.reread();
    }
    setHeld(true);
  };
  const letGo = useEffectEvent((): void => {
    if (asking === "failed") {
      notify("FLOWS.NOT_LOADED");
    } else if (asking === "goes") {
      create();
    }
  });
  const settled = held && asking !== "unread";
  useEffect(() => {
    if (settled) {
      letGo();
    }
  }, [settled]);
  const launch = onRepositoryMissing ?? launchOnceRead;
  const canLaunch = onRepositoryMissing !== null || canCreate;

  useConfirm(launch, canLaunch);
  useClose((event) => {
    if (!typedIn(event)) {
      void navigate({ to: "/tasks/$taskId", params: { taskId } });
    }
  });

  return (
    <>
      <HeaderPortal slot="title">
        <span className="flex min-w-0 items-center gap-1.5">
          <WorkTitle taskId={taskId} title={title} tone="muted" />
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
      <LaunchAccount agents={agents} space={space} />
      <PromptStage
        header={
          <PageHeader
            scale="prompt"
            title={newSessionLabel(standalone)}
            description={
              <>
                in <span className="text-foreground">{title}</span>
              </>
            }
          />
        }
      >
        <PromptBlock
          prompt={prompt}
          onPromptChange={(text) => {
            setHeld(false);
            draft.change(taskId, text);
          }}
          placeholder={PROMPT_PLACEHOLDER}
          skills={skills.skills}
          flows={flows.flows}
          calling={calling}
          onSkillListOpen={() => {
            skills.reread();
            flows.reread();
          }}
          pathOfFile={pathOfFile}
          onNoPath={() => {
            notify("DROP.NO_PATH");
          }}
          canLaunch={canLaunch}
          starting={held && !settled}
          onLaunch={launch}
          menus={
            <>
              {repositoryMenu}
              <AgentMenus chosen={chosen} />
            </>
          }
        />
        <LabelledInputs
          start={labelled}
          repo={repo}
          skills={skills}
          called={called}
          onEdited={() => {
            setHeld(false);
          }}
          onLaunch={launch}
        />
        <FlowVersion version={version} />
        <ComposerNote
          problem={problem}
          offered={choice?.offered !== false}
          tooLong={tooLong}
          flowNote={flowNote}
        >
          {note}
        </ComposerNote>
        {dialog}
        <LabelQuestion
          open={held}
          start={inTask}
          onClose={() => {
            setHeld(false);
          }}
          onChange={create}
          onNewTask={createElsewhere}
        />
      </PromptStage>
    </>
  );
}
