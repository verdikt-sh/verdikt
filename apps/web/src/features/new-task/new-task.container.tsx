import type { Effort, LaunchFrom } from "@repo/sdk";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { useAgentLaunchBlock } from "~/api/claude-code.queries";
import { useCreateTask } from "~/api/task.mutations";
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
import {
  type ChosenEffort,
  PromptForm,
} from "~/features/new-task/components/prompt-form";
import { useFlowStartAsk } from "~/features/new-task/hooks/use-flow-start-ask";
import { useFlowSummary } from "~/features/new-task/hooks/use-flow-summary";
import { useLaunchedFlow } from "~/features/new-task/hooks/use-launched-flow";
import { useSessionArrival } from "~/features/new-task/hooks/use-session-arrival";
import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import { useDraftActions } from "~/features/new-task/stores/draft";
import { useFlowFillActions } from "~/features/new-task/stores/flow-fills";
import { useClose } from "~/hooks/use-close";
import type { FlowView } from "~/lib/flow-view-storage";
import { NO_FLOW, NO_FLOW_NAME } from "~/lib/new-task-search";
import type { NewTask } from "~/lib/task-cache";

type Started = {
  start: NewTask;
  flow: boolean;
  onSent: () => void;
  onRefused: () => void;
};

type Launch = {
  launch: (started: Started) => void;
  starting: boolean;
  dialog: ReactNode;
};

const ignored = (): void => undefined;

export function NewTaskContainer() {
  const agentLaunchBlock = useAgentLaunchBlock();
  return agentLaunchBlock === null ? (
    <NewTaskScreen />
  ) : (
    <>
      <HeaderPortal slot="title">
        <HeaderTitle tone="current">New task</HeaderTitle>
      </HeaderPortal>
      <NewTaskUnavailable reason={agentLaunchBlock} />
    </>
  );
}

function useLaunch(back: () => void): Launch {
  const { arrive, starting, dialog } = useSessionArrival();
  const createTask = useCreateTask();
  return {
    starting,
    dialog,
    launch: ({ start, flow, onSent, onRefused }) => {
      arrive({
        at: { taskId: start.id, sessionId: start.session.id },
        flow: flow
          ? {
              repoId: start.repoId,
              prompt: start.prompt,
              inputs: start.inputs,
              from: start.from,
              startRef: start.startRef,
              taskId: null,
              model: start.session.model,
              effort: start.session.effort,
              permissionMode: start.session.permissionMode,
              fastMode: start.session.fastMode,
            }
          : null,
        send: async () => {
          const created = await createTask.mutateAsync(start);
          onSent();
          return created;
        },
        refused: { code: "TASK.NOT_CREATED", restore: onRefused, back },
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
  } = useSearch({ from: "/_app/new-task" });
  const { home } = useTaskRepo(flow === "" ? pick : flow);
  const repo = home?.id ?? named;
  const [view, setView] = useState<FlowView>("list");
  const [effort, setEffort] = useState<Effort | null>(null);
  const shown = { view, onView: setView };
  if (flow === "") {
    return <ChoiceScreen pick={pick} shown={shown} />;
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
      shown={shown}
    />
  );
}

function ChoiceScreen({ pick, shown }: { pick: string; shown: ShownView }) {
  const navigate = useNavigate();
  const { launch, starting, dialog } = useLaunch(ignored);
  return (
    <>
      <FlowChoice
        pick={pick}
        shown={shown}
        starting={starting}
        onOpen={({ id, from, repo }) => {
          void navigate({
            to: "/new-task",
            search: { flow: id, from, repo },
          });
        }}
        onLaunch={(start) => {
          launch({ start, flow: true, onSent: ignored, onRefused: ignored });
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
  shown,
}: {
  id: string;
  repo: string;
  from: LaunchFrom;
  shown: ShownView;
}) {
  const navigate = useNavigate();
  const read = useLaunchedFlow(id, { from, start: useFlowStartAsk(id) });
  const summary = useFlowSummary(id);
  const { clear } = useFlowFillActions();
  const { launch, starting, dialog } = useLaunch(ignored);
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
            search: { flow: id, from: next, repo },
            replace: true,
          });
        }}
        back={back}
        shown={shown}
        starting={starting}
        onLaunch={(start) => {
          launch({
            start,
            flow: true,
            onSent: () => {
              clear(id);
            },
            onRefused: ignored,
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
  const navigate = useNavigate();
  const draft = useDraftActions();
  const back = { pick: NO_FLOW, repo };
  const { launch, dialog } = useLaunch(() => {
    void navigate({
      to: "/new-task",
      search: { flow: NO_FLOW, repo },
      replace: true,
    });
  });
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
        onLaunch={(start, startsFlow) => {
          draft.clear();
          launch({
            start,
            flow: startsFlow,
            onSent: ignored,
            onRefused: () => {
              draft.restore(start.prompt);
            },
          });
        }}
      />
      {dialog}
    </LaunchFrame>
  );
}
