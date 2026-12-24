import type { LaunchFrom } from "@repo/sdk";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect } from "react";

import { useAgentLaunchBlock } from "~/api/claude-code.queries";
import { useCreateTask } from "~/api/task.mutations";
import { PageHeader } from "~/components/app-shell/page";
import { Button } from "~/components/ui/button";
import { FlowChoice } from "~/features/new-task/components/flow-choice";
import { FlowForm } from "~/features/new-task/components/flow-form";
import { NewTaskUnavailable } from "~/features/new-task/components/new-task-unavailable";
import { PromptBlock } from "~/features/new-task/components/prompt-block";
import { PromptStage } from "~/features/new-task/components/prompt-stage";
import { useComposer } from "~/features/new-task/hooks/use-composer";
import { useSessionArrival } from "~/features/new-task/hooks/use-session-arrival";
import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import { typedIn } from "~/features/new-task/lib/composer";
import { mayStartAFlow } from "~/features/new-task/lib/skill-tokens";
import { useDraft, useDraftActions } from "~/features/new-task/stores/draft";
import { useClose } from "~/hooks/use-close";
import { pathOfFile } from "~/lib/dropped-file";
import { NO_FLOW } from "~/lib/new-task-search";
import { notify } from "~/lib/notify";
import type { NewTask } from "~/lib/task-cache";

type Started = { start: NewTask; flow: boolean; restore: () => void };

type Launch = {
  launch: (started: Started) => void;
  starting: boolean;
  dialog: React.ReactNode;
};

const TITLE = "What are we working on?";

export function NewTaskContainer() {
  const agentLaunchBlock = useAgentLaunchBlock();
  return agentLaunchBlock === null ? (
    <NewTaskScreen />
  ) : (
    <NewTaskUnavailable reason={agentLaunchBlock} />
  );
}

function useLaunch(back: () => void): Launch {
  const { arrive, starting, dialog } = useSessionArrival();
  const createTask = useCreateTask();
  return {
    starting,
    dialog,
    launch: ({ start, flow, restore }) => {
      arrive({
        at: { taskId: start.id, sessionId: start.session.id },
        flow: flow
          ? {
              repoId: start.repoId,
              prompt: start.prompt,
              inputs: start.inputs,
              from: start.from,
              taskId: null,
              model: start.session.model,
              effort: start.session.effort,
              permissionMode: start.session.permissionMode,
              fastMode: start.session.fastMode,
            }
          : null,
        send: async () => createTask.mutateAsync(start),
        refused: { code: "TASK.NOT_CREATED", restore, back },
      });
    },
  };
}

function NewTaskScreen() {
  const {
    flow,
    pick,
    from,
    repo: named,
  } = useSearch({ from: "/_app/new-task" });
  const { repo, home, flows } = useTaskRepo(pick);
  const repoId = home?.id ?? named;
  const offersFlows = repo !== null && flows.flows.length > 0;
  if (flow === "") {
    if (flows.loading) {
      return (
        <PromptStage header={<PageHeader scale="prompt" title={TITLE} />}>
          {null}
        </PromptStage>
      );
    }
    if (offersFlows) {
      return <ChoiceScreen repo={repo} flows={flows.flows} pick={pick} />;
    }
  }
  if (flow === "" || flow === NO_FLOW) {
    return (
      <NewTaskForm repoId={repoId} chip={offersFlows} settle={flow === ""} />
    );
  }
  return <FlowFormScreen repoId={repoId} id={flow} from={from} />;
}

function ChoiceScreen({
  repo,
  flows,
  pick,
}: {
  repo: { id: string; name: string };
  flows: ReturnType<typeof useTaskRepo>["flows"]["flows"];
  pick: string;
}) {
  const navigate = useNavigate();
  useClose((event) => {
    if (!typedIn(event)) {
      void navigate({ to: "/" });
    }
  });
  return (
    <PromptStage
      wide
      header={
        <PageHeader
          scale="prompt"
          title={TITLE}
          description="Pick a flow, or start a plain session."
        />
      }
    >
      <FlowChoice
        repo={repo}
        flows={flows}
        pick={pick}
        onContinue={(id, from) => {
          void navigate({
            to: "/new-task",
            search: { flow: id, from, repo: repo.id },
          });
        }}
      />
    </PromptStage>
  );
}

function FlowFormScreen({
  repoId,
  id,
  from,
}: {
  repoId: string;
  id: string;
  from: LaunchFrom;
}) {
  const navigate = useNavigate();
  const { launch, starting, dialog } = useLaunch(() => {
    void navigate({
      to: "/new-task",
      search: { flow: id, from, repo: repoId },
      replace: true,
    });
  });
  return (
    <PromptStage header={null}>
      <FlowForm
        id={id}
        from={from}
        starting={starting}
        onFromChange={(next) => {
          void navigate({
            to: "/new-task",
            search: { flow: id, from: next, repo: repoId },
            replace: true,
          });
        }}
        onLaunch={(start) => {
          launch({ start, flow: true, restore: () => undefined });
        }}
        onClose={() => {
          void navigate({ to: "/" });
        }}
      />
      {dialog}
    </PromptStage>
  );
}

function NoFlowChip({ repoId }: { repoId: string }) {
  return (
    <p className="mb-2 flex items-center gap-2 text-note-muted">
      <span className="rounded-md border px-2 py-0.5 text-foreground">
        No flow
      </span>
      <Button variant="inline-link" size="inline" asChild>
        <Link to="/new-task" search={{ repo: repoId }}>
          Change
        </Link>
      </Button>
    </p>
  );
}

function useSettledOnNoFlow(settle: boolean, repoId: string): void {
  const navigate = useNavigate();
  useEffect(() => {
    if (settle) {
      void navigate({
        to: "/new-task",
        search: { flow: NO_FLOW, repo: repoId },
        replace: true,
      });
    }
  }, [settle, repoId, navigate]);
}

function NewTaskForm({
  repoId,
  chip,
  settle,
}: {
  repoId: string;
  chip: boolean;
  settle: boolean;
}) {
  const navigate = useNavigate();
  useSettledOnNoFlow(settle, repoId);
  const prompt = useDraft();
  const draft = useDraftActions();
  const { launch, dialog } = useLaunch(() => {
    void navigate({
      to: "/new-task",
      search: { flow: NO_FLOW, repo: repoId },
      replace: true,
    });
  });
  const composer = useComposer({
    prompt,
    onLaunch: (start) => {
      draft.clear();
      launch({
        start,
        flow: mayStartAFlow(start.prompt, composer.flows),
        restore: () => {
          draft.restore(prompt);
        },
      });
    },
    onClose: () => {
      void navigate({ to: "/" });
    },
  });

  return (
    <PromptStage header={<PageHeader scale="prompt" title={TITLE} />}>
      {chip && <NoFlowChip repoId={repoId} />}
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
