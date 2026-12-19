import type { FlowSummary } from "@repo/sdk";
import { Workflow } from "lucide-react";

import {
  fixedSource,
  type MenuContext,
  type Source,
} from "~/features/command-menu/lib/sources";
import type { Candidate } from "~/lib/match";

const NO_FLOWS: readonly FlowSummary[] = [];

function flowCandidate(flow: FlowSummary): Candidate {
  return { name: flow.token, context: flow.description };
}

export function flowsSource({
  flows,
  rowContext,
}: MenuContext): Source<FlowSummary> {
  const blocked = rowContext.agentLaunchBlock !== null;
  return fixedSource({
    heading: "Flows",
    rows: flows,
    resting: NO_FLOWS,
    candidate: flowCandidate,
    present: ({ row, nameMarks, contextMarks }) => ({
      id: `new-task-flow:${row.id}`,
      icon: Workflow,
      name: { text: row.token, marks: nameMarks },
      context:
        row.description === null
          ? null
          : { text: row.description, marks: contextMarks },
      end: row.problem === null ? null : { kind: "note", text: row.problem },
      disabled: blocked || !row.launchable,
      faded: false,
      run: ({ go }) => go({ to: "/new-task", search: { flow: row.id } }),
    }),
  });
}
