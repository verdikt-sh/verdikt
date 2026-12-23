import type { FlowDetail, LaunchFrom } from "@repo/sdk";

import { HeaderTitle } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { RunFrom } from "~/components/run-from";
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
import {
  LaunchFrame,
  LaunchPane,
} from "~/features/new-task/components/launch-frame";
import {
  type OpenedFlow,
  type PreviewedFlow,
  useFlowPick,
} from "~/features/new-task/hooks/use-flow-pick";
import { useConfirm } from "~/hooks/use-confirm";
import { continueLabelOf, launchProblemOf } from "~/lib/flow-launch-from";
import { launchesFromList } from "~/lib/launch-ask";
import { NO_FLOW, NO_FLOW_NAME, PLAIN_SESSION } from "~/lib/new-task-search";
import type { NewTask } from "~/lib/task-cache";

type FlowChoiceProps = {
  pick: string;
  shown: ShownView;
  starting: boolean;
  onOpen: (opened: OpenedFlow) => void;
  onLaunch: (start: NewTask) => void;
};

type Actions = { starting: boolean; onOpen: () => void; onLaunch: () => void };

function PickedAction({
  flow,
  from,
  actions: { starting, onOpen, onLaunch },
}: {
  flow: FlowDetail;
  from: LaunchFrom;
  actions: Actions;
}) {
  const problem = launchProblemOf(flow, from);
  const direct = launchesFromList(flow);
  return (
    <>
      {problem === null ? (
        <AsksFor flow={flow} />
      ) : (
        <ErrorLine id="flow-launch-problem" text={problem} />
      )}
      <Button
        size="sm"
        className="ml-auto max-w-full min-w-0 shrink-0"
        disabled={problem !== null}
        aria-disabled={starting ? true : undefined}
        onClick={direct ? onLaunch : onOpen}
      >
        <span className="truncate">
          {direct ? "Launch" : continueLabelOf(flow, from)}
        </span>
        {direct ? (
          <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
        ) : (
          <Kbd tone="on-primary">↵</Kbd>
        )}
      </Button>
    </>
  );
}

function NoFlowPane({ onOpen }: { onOpen: () => void }) {
  return (
    <LaunchPane
      label="Preview"
      header={
        <PaneHeader description={PLAIN_SESSION}>
          <p className="text-section-title">{NO_FLOW_NAME}</p>
        </PaneHeader>
      }
      footer={
        <Button size="sm" className="ml-auto" onClick={onOpen}>
          Continue without a flow
          <Kbd tone="on-primary">↵</Kbd>
        </Button>
      }
    >
      {null}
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
  actions,
}: {
  previewed: PreviewedFlow;
  shown: ShownView;
  actions: Actions;
}) {
  return (
    <LaunchPane
      label="Preview"
      header={<FlowPaneHeader flow={flow ?? summary} shown={shown} />}
      footer={
        flow !== null && (
          <PickedAction flow={flow} from={from} actions={actions} />
        )
      }
    >
      {flow === null ? (
        !loading && <FlowNotLoaded failed={failed} />
      ) : (
        <div className="flex h-full flex-col">
          <div className="px-4 pt-3 empty:hidden">
            <RunFrom flow={flow} from={from} onChange={onFrom} />
          </div>
          <FlowSteps key={flow.id} flow={flow} view={shown.view} />
        </div>
      )}
    </LaunchPane>
  );
}

export function FlowChoice({
  pick,
  shown,
  starting,
  onOpen,
  onLaunch,
}: FlowChoiceProps) {
  const { list, previewed } = useFlowPick({ pick, starting, onOpen, onLaunch });
  useConfirm(list.launch, list.picked !== null);
  return (
    <LaunchFrame
      split="list"
      breadcrumb={<HeaderTitle tone="current">New task</HeaderTitle>}
      intro="Pick a flow, or start a plain session."
    >
      <FlowList list={list} />
      {previewed !== null && (
        <FlowPreview
          previewed={previewed}
          shown={shown}
          actions={{ starting, onOpen: list.open, onLaunch: list.launch }}
        />
      )}
      {list.picked === NO_FLOW && <NoFlowPane onOpen={list.open} />}
      {list.picked === null && <div className="min-h-0 min-w-0" />}
    </LaunchFrame>
  );
}
