import type { FlowDetail, FlowSummary, LaunchFrom } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { MessageSquare } from "lucide-react";
import { type ReactNode, type RefObject, useRef } from "react";

import { DraftLabels } from "~/components/app-shell/draft-labels";
import { ErrorLine } from "~/components/error-line";
import { RunFrom } from "~/components/run-from";
import { RunsWhere } from "~/components/runs-where";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import {
  AsksFor,
  FlowNotLoaded,
} from "~/features/new-task/components/flow-asks";
import { FlowList } from "~/features/new-task/components/flow-list";
import {
  FlowPaneHeader,
  PaneHeader,
  type ShownView,
} from "~/features/new-task/components/flow-pane-header";
import { FlowSteps } from "~/features/new-task/components/flow-steps";
import { LaunchAccount } from "~/features/new-task/components/launch-account";
import {
  LaunchFrame,
  LaunchPane,
} from "~/features/new-task/components/launch-frame";
import { PaneNote } from "~/features/new-task/components/pane-note";
import {
  type LaunchedPick,
  type OpenedFlow,
  type PreviewedFlow,
  useFlowPick,
} from "~/features/new-task/hooks/use-flow-pick";
import { useFlowStartAsk } from "~/features/new-task/hooks/use-flow-start-ask";
import { useConfirm } from "~/hooks/use-confirm";
import { continuesWith, launchProblemOf } from "~/lib/flow-launch-from";
import { launchesFromList } from "~/lib/launch-ask";
import { MESSAGES } from "~/lib/messages";
import { flowSetLabels, takenKeys } from "~/lib/new-task-labels";
import { NO_FLOW, NO_FLOW_NAME } from "~/lib/new-task-search";
import { AT_DEFAULT } from "~/lib/start-ask";
import type { NewTask } from "~/lib/task-cache";

const NO_VALUES: Readonly<Record<string, string>> = {};

type FlowChoiceProps = {
  pick: string;
  from: LaunchFrom;
  shown: ShownView;
  starting: boolean;
  onOpen: (opened: OpenedFlow) => void;
  onLaunch: (start: NewTask, launched: LaunchedPick) => void;
};

type Opening = {
  to: OpenedFlow;
  onOpen: () => void;
};

type Launching = {
  starting: boolean;
  button: RefObject<HTMLButtonElement | null>;
  onLaunch: () => void;
};

function ContinueLabel({ children }: { children: ReactNode }) {
  return (
    <span className="truncate">
      Continue{" "}
      <span className="sr-only @xl/launch:not-sr-only">{children}</span>
    </span>
  );
}

function ContinueLink({
  opening: { to, onOpen },
  children,
}: {
  opening: Opening;
  children: ReactNode;
}) {
  return (
    <Button size="sm" className="ml-auto max-w-full min-w-0 shrink-0" asChild>
      <Link
        to="/new-task"
        search={{ flow: to.id, from: to.from, repo: to.repo }}
        onClick={onOpen}
      >
        <ContinueLabel>{children}</ContinueLabel>
        <Kbd tone="on-primary">↵</Kbd>
      </Link>
    </Button>
  );
}

function PickedAction({
  known,
  flow,
  opening,
  launching: { starting, button, onLaunch },
}: {
  known: FlowDetail | FlowSummary;
  flow: FlowDetail | null;
  opening: Opening;
  launching: Launching;
}) {
  const { from } = opening.to;
  const problem = flow === null ? null : launchProblemOf(flow, from);
  if (problem !== null) {
    return (
      <>
        <ErrorLine id="flow-launch-problem" text={problem} />
        <Button
          size="sm"
          className="ml-auto max-w-full min-w-0 shrink-0"
          disabled
        >
          <ContinueLabel>{continuesWith(known, from)}</ContinueLabel>
        </Button>
      </>
    );
  }
  if (!launchesFromList(known)) {
    return (
      <>
        <AsksFor flow={known} />
        <ContinueLink opening={opening}>
          {continuesWith(known, from)}
        </ContinueLink>
      </>
    );
  }
  return (
    <>
      {known.onCheckout && <RunsWhere onCheckout />}
      <div className="-my-1 -mr-1 -ml-2.5 max-h-28 min-w-0 overflow-y-auto py-1 pr-1 pl-2.5">
        <DraftLabels
          draft={known.id}
          fromFlow={flowSetLabels(known, NO_VALUES)}
          taken={takenKeys(known)}
        />
      </div>
      <Button
        ref={button}
        size="sm"
        className="ml-auto shrink-0"
        aria-disabled={starting ? true : undefined}
        onClick={onLaunch}
      >
        Launch
        <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
      </Button>
    </>
  );
}

function NoFlowPane({ opening }: { opening: Opening }) {
  return (
    <LaunchPane
      label="Preview"
      header={
        <PaneHeader description="A plain session: you talk to your agent.">
          <p className="text-section-title">{NO_FLOW_NAME}</p>
        </PaneHeader>
      }
      footer={
        <>
          <p className="truncate text-note-muted">You write the prompt next.</p>
          <ContinueLink opening={opening}>without a flow</ContinueLink>
        </>
      }
    >
      <div className="flex min-h-full flex-col p-4">
        <PaneNote icon={MessageSquare} title="Just you and your agent">
          One session in its own worktree, no steps.
        </PaneNote>
      </div>
    </LaunchPane>
  );
}

function FlowPreview({
  previewed: {
    summary,
    detail: { flow, loading, failed },
    from,
    onFrom,
  },
  shown,
  opening,
  launching,
}: {
  previewed: PreviewedFlow;
  shown: ShownView;
  opening: Opening;
  launching: Launching;
}) {
  const start = useFlowStartAsk(summary.id) ?? AT_DEFAULT;
  return (
    <LaunchPane
      label="Preview"
      header={
        <FlowPaneHeader
          flow={flow ?? summary}
          shown={shown}
          runFrom={
            flow !== null && (
              <RunFrom
                flow={flow}
                from={from}
                start={start}
                onChange={onFrom}
              />
            )
          }
        />
      }
      footer={
        (flow !== null || loading) && (
          <PickedAction
            known={flow ?? summary}
            flow={flow}
            opening={opening}
            launching={launching}
          />
        )
      }
    >
      {flow === null ? (
        !loading && (
          <FlowNotLoaded
            text={MESSAGES[failed ? "FLOWS.NOT_LOADED" : "FLOW.NOT_FOUND"].text}
          />
        )
      ) : (
        <FlowSteps key={flow.id} flow={flow} view={shown.view} besideList />
      )}
    </LaunchPane>
  );
}

export function FlowChoice({
  pick,
  from,
  shown,
  starting,
  onOpen,
  onLaunch,
}: FlowChoiceProps) {
  const launchButton = useRef<HTMLButtonElement>(null);
  const { agents, list, previewed } = useFlowPick({
    pick,
    from,
    starting,
    onOpen,
    onLaunch,
    focusLaunch: () => {
      launchButton.current?.focus();
    },
  });
  useConfirm(list.launch, list.picked !== null);
  const openingOf = (id: string, version: LaunchFrom): Opening => ({
    to: { id, from: version, repo: list.repo },
    onOpen: list.remember,
  });
  return (
    <LaunchFrame
      split="list"
      breadcrumb={<span className="truncate text-item-title">New task</span>}
      intro="Pick a flow, or start a plain session."
    >
      <LaunchAccount agents={agents} />
      <FlowList list={list} />
      {previewed !== null && (
        <FlowPreview
          previewed={previewed}
          shown={shown}
          opening={openingOf(previewed.summary.id, previewed.from)}
          launching={{
            starting,
            button: launchButton,
            onLaunch: list.launch,
          }}
        />
      )}
      {list.picked === NO_FLOW && (
        <NoFlowPane opening={openingOf(NO_FLOW, "base")} />
      )}
      {list.picked === null && (
        <div className="flex min-h-0 min-w-0 items-center justify-center p-4">
          {list.rows.length === 0 && (
            <p className="text-center text-note-muted">
              Pick a flow to see its steps.
            </p>
          )}
        </div>
      )}
    </LaunchFrame>
  );
}
