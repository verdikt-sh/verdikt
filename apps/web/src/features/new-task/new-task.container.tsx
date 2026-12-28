import type { Effort, LaunchFrom } from "@repo/sdk";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { useAnyAgentLaunchBlock } from "~/api/agent.queries";
import { useCreateTask } from "~/api/task.mutations";
import { AccountLabel } from "~/components/app-shell/account-label";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle } from "~/components/app-shell/page";
import { FlowChoice } from "~/features/new-task/components/flow-choice";
import { FlowForm } from "~/features/new-task/components/flow-form";
import type { ShownView } from "~/features/new-task/components/flow-pane-header";
import {
  type BackToList,
  LaunchBreadcrumb,
} from "~/features/new-task/components/launch-breadcrumb";
import { LaunchFrame } from "~/features/new-task/components/launch-frame";
import { NewTaskUnavailable } from "~/features/new-task/components/new-task-unavailable";
import { PromptForm } from "~/features/new-task/components/prompt-form";
import type { ChosenEffort } from "~/features/new-task/hooks/use-agent-choice";
import { useFlowStartAsk } from "~/features/new-task/hooks/use-flow-start-ask";
import { useFlowSummary } from "~/features/new-task/hooks/use-flow-summary";
import { useLaunchedFlow } from "~/features/new-task/hooks/use-launched-flow";
import { useSessionArrival } from "~/features/new-task/hooks/use-session-arrival";
import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import { useDraftActions } from "~/features/new-task/stores/draft";
import { useFlowFillActions } from "~/features/new-task/stores/flow-fills";
import { useClose } from "~/hooks/use-close";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useNewTaskLabelActions } from "~/hooks/use-new-task-labels";
import { TASK_AGENT } from "~/lib/agents";
import type { FlowView } from "~/lib/flow-view-storage";
import {
  NO_FLOW,
  NO_FLOW_NAME,
  type NewTaskSearch,
} from "~/lib/new-task-search";
import type { NewTask } from "~/lib/task-cache";

type Started = {
  start: NewTask;
  onSent: () => void;
  onRefused: () => void;
  back: Partial<NewTaskSearch>;
};

type Launch = {
  launch: (started: Started) => void;
  starting: boolean;
  dialog: ReactNode;
};

const ignored = (): void => undefined;

export function NewTaskContainer() {
  const agentLaunchBlock = useAnyAgentLaunchBlock();
  const { current } = useShownSpace();
  return agentLaunchBlock === null ? (
    <>
      <HeaderPortal slot="actions">
        <AccountLabel space={current} />
      </HeaderPortal>
      <NewTaskScreen />
    </>
  ) : (
    <>
      <HeaderPortal slot="title">
        <HeaderTitle tone="current">New task</HeaderTitle>
      </HeaderPortal>
      <NewTaskUnavailable reason={agentLaunchBlock} />
    </>
  );
}

function useLaunch(): Launch {
  const navigate = useNavigate();
  const { arrive, starting, dialog } = useSessionArrival();
  const createTask = useCreateTask();
  return {
    starting,
    dialog,
    launch: ({ start, onSent, onRefused, back }) => {
      arrive({
        space: start.orgId,
        agent: start.session.agent ?? TASK_AGENT,
        at: { taskId: start.id, sessionId: start.session.id },
        flowWaitsOn: "task-page",
        asks: {
          repoId: start.repoId,
          prompt: start.prompt,
          inputs: start.inputs,
          from: start.from,
          agent: start.session.agent,
          stepsAgent: start.stepsAgent,
          startRef: start.startRef,
          taskId: null,
          model: start.session.model,
          effort: start.session.effort,
          permissionMode: start.session.permissionMode,
          fastMode: start.session.fastMode,
        },
        send: async (answers) => {
          const created = await createTask.mutateAsync({
            ...start,
            ...answers,
          });
          onSent();
          return created;
        },
        refused: {
          code: "TASK.NOT_CREATED",
          restore: onRefused,
          back: () =>
            navigate({ to: "/new-task", search: back, replace: true }),
        },
      });
    },
  };
}

function useBackOnEscape(back: BackToList): void {
  const navigate = useNavigate();
  useClose(() => {
    void navigate({ to: "/new-task", search: back });
  });
}

function NewTaskScreen() {
  const {
    flow,
    pick,
    from,
    repo: named,
    like,
  } = useSearch({ from: "/_app/new-task" });
  const { home } = useTaskRepo(flow === "" ? pick : flow);
  const repo = home?.id ?? named;
  const [view, setView] = useState<FlowView>("list");
  const [effort, setEffort] = useState<Effort | null>(null);
  const shown = { view, onView: setView };
  if (flow === "") {
    return <ChoiceScreen pick={pick} from={from} shown={shown} />;
  }
  if (flow === NO_FLOW) {
    return (
      <PromptScreen
        repo={repo}
        chosenEffort={{ effort, onEffort: setEffort }}
      />
    );
  }
  return (
    <FlowFormScreen
      key={flow}
      id={flow}
      repo={repo}
      from={from}
      like={like}
      shown={shown}
    />
  );
}

function ChoiceScreen({
  pick,
  from,
  shown,
}: {
  pick: string;
  from: LaunchFrom;
  shown: ShownView;
}) {
  const navigate = useNavigate();
  const labels = useNewTaskLabelActions();
  const { launch, starting, dialog } = useLaunch();
  return (
    <>
      <FlowChoice
        pick={pick}
        from={from}
        shown={shown}
        starting={starting}
        onOpen={(opened) => {
          void navigate({
            to: "/new-task",
            search: { flow: opened.id, from: opened.from, repo: opened.repo },
          });
        }}
        onLaunch={(start, { id, from: launchedFrom, repo }) => {
          const labelled = labels.read(id);
          launch({
            start,
            onSent: () => {
              labels.clearUnlessChanged(id, labelled);
            },
            onRefused: ignored,
            back: { pick: id, from: launchedFrom, repo },
          });
        }}
      />
      {dialog}
    </>
  );
}

function FlowFormScreen({
  id,
  repo,
  from,
  like,
  shown,
}: {
  id: string;
  repo: string;
  from: LaunchFrom;
  like: string;
  shown: ShownView;
}) {
  const navigate = useNavigate();
  const read = useLaunchedFlow(id, { from, start: useFlowStartAsk(id) });
  const summary = useFlowSummary(id);
  const fills = useFlowFillActions();
  const labels = useNewTaskLabelActions();
  const { launch, starting, dialog } = useLaunch();
  const back = { pick: id, repo };
  useBackOnEscape(back);
  return (
    <LaunchFrame
      split="form"
      breadcrumb={
        <LaunchBreadcrumb back={back}>
          <span className="font-mono">{(read.flow ?? summary)?.token}</span>
        </LaunchBreadcrumb>
      }
      intro="Fill in what the flow needs, then launch it."
    >
      <FlowForm
        id={id}
        summary={summary}
        read={read}
        from={from}
        onFrom={(next) => {
          void navigate({
            to: "/new-task",
            search: { flow: id, from: next, repo, like },
            replace: true,
          });
        }}
        back={back}
        shown={shown}
        starting={starting}
        onLaunch={(start) => {
          const launched = fills.read(id);
          const labelled = labels.read(id);
          launch({
            start,
            onSent: () => {
              fills.clearUnlessChanged(id, launched);
              labels.clearUnlessChanged(id, labelled);
            },
            onRefused: ignored,
            back: { flow: id, from, repo, like },
          });
        }}
      />
      {dialog}
    </LaunchFrame>
  );
}

function PromptScreen({
  repo,
  chosenEffort,
}: {
  repo: string;
  chosenEffort: ChosenEffort;
}) {
  const draft = useDraftActions();
  const labels = useNewTaskLabelActions();
  const back = { pick: NO_FLOW, repo };
  const { launch, starting, dialog } = useLaunch();
  useBackOnEscape(back);
  return (
    <LaunchFrame
      split="prompt"
      breadcrumb={
        <LaunchBreadcrumb back={back}>{NO_FLOW_NAME}</LaunchBreadcrumb>
      }
      intro="Say what you want, then launch it."
    >
      <PromptForm
        back={back}
        chosenEffort={chosenEffort}
        starting={starting}
        onLaunch={(start) => {
          draft.clear();
          labels.clear(NO_FLOW);
          launch({
            start,
            onSent: ignored,
            onRefused: () => {
              draft.restore(start.prompt);
              labels.restore(NO_FLOW, start.labels);
            },
            back: { flow: NO_FLOW, repo },
          });
        }}
      />
      {dialog}
    </LaunchFrame>
  );
}
