import type { FlowDetail, FlowSummary, LaunchFrom } from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import { RunFrom } from "~/components/run-from";
import { RunsWhere } from "~/components/runs-where";
import { Button } from "~/components/ui/button";
import {
  FlowPaneHeader,
  type ShownView,
} from "~/features/new-task/components/flow-pane-header";
import { FlowSteps } from "~/features/new-task/components/flow-steps";
import { LaunchPane } from "~/features/new-task/components/launch-frame";

export function StepsPane({
  known,
  flow,
  from,
  onFrom,
  shown,
}: {
  known: FlowDetail | FlowSummary;
  flow: FlowDetail | null;
  from: LaunchFrom;
  onFrom: (from: LaunchFrom) => void;
  shown: ShownView;
}) {
  return (
    <LaunchPane
      label="Steps of the flow"
      header={<FlowPaneHeader flow={known} shown={shown} />}
      footer={
        <>
          <RunsWhere onCheckout={known.onCheckout} />
          <Button variant="ghost-muted" size="sm" asChild>
            <Link to="/flows/$flowId" params={{ flowId: known.id }}>
              <span>
                Open
                <span className="sr-only @2xl/launch:not-sr-only">
                  {" "}
                  the flow
                </span>
              </span>
            </Link>
          </Button>
        </>
      }
    >
      {flow !== null && (
        <div className="flex h-full flex-col">
          <div className="px-4 pt-3 empty:hidden">
            <RunFrom flow={flow} from={from} onChange={onFrom} />
          </div>
          <FlowSteps flow={flow} view={shown.view} />
        </div>
      )}
    </LaunchPane>
  );
}
