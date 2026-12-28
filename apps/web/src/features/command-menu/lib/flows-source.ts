import type { FlowSummary, LaunchFrom } from "@repo/sdk";
import { Workflow } from "lucide-react";

import {
  fixedSource,
  type MenuContext,
  type Source,
} from "~/features/command-menu/lib/sources";
import {
  filesDiffer,
  hasLocalCopy,
  localSourceOf,
} from "~/lib/flow-launch-from";
import type { Candidate } from "~/lib/match";

type FlowLaunch = { flow: FlowSummary; from: LaunchFrom };

const NO_FLOWS: readonly FlowLaunch[] = [];

function nameOf({ flow, from }: FlowLaunch): string {
  return from === "local" && flow.local !== null
    ? `${flow.token} · ${localSourceOf(flow.local)}`
    : flow.token;
}

function flowCandidate(launch: FlowLaunch): Candidate {
  return { name: nameOf(launch), context: launch.flow.description };
}

function launchesOf(flows: readonly FlowSummary[]): FlowLaunch[] {
  return flows.flatMap((flow): FlowLaunch[] =>
    hasLocalCopy(flow)
      ? [
          { flow, from: "base" },
          { flow, from: "local" },
        ]
      : [{ flow, from: "base" }],
  );
}

function endOf({ flow, from }: FlowLaunch): string | null {
  if (flow.problem !== null) {
    return flow.problem;
  }
  return from === "local" && flow.local !== null
    ? filesDiffer(flow.local.files)
    : null;
}

export function flowsSource({
  flows,
  rowContext,
}: MenuContext): Source<FlowLaunch> {
  const blocked = rowContext.agentLaunchBlocks.any !== null;
  return fixedSource({
    heading: "Flows",
    rows: launchesOf(flows),
    resting: NO_FLOWS,
    candidate: flowCandidate,
    present: ({ row, nameMarks, contextMarks }) => {
      const end = endOf(row);
      return {
        id: `new-task-flow:${row.flow.id}:${row.from}`,
        icon: Workflow,
        name: { text: nameOf(row), marks: nameMarks },
        context:
          row.flow.description === null
            ? null
            : { text: row.flow.description, marks: contextMarks },
        end: end === null ? null : { kind: "note", text: end },
        disabled: blocked || !row.flow.launchable,
        faded: false,
        run: ({ go }) =>
          go({
            to: "/new-task",
            search:
              row.from === "local"
                ? { flow: row.flow.id, from: "local" }
                : { flow: row.flow.id },
          }),
      };
    },
  });
}
