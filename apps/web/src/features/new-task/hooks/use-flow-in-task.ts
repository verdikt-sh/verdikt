import type { FlowInput, FlowSummary } from "@repo/sdk";

import type { useFlows } from "~/api/flow.queries";
import { type TaskLabelsRead, useTaskLabelsRead } from "~/api/label.queries";
import {
  useFlowFill,
  useFlowFillActions,
} from "~/features/new-task/stores/flow-fills";
import type { FormValues } from "~/lib/flow-form";
import { type FlowInTask, flowInTaskOf, hasLabelOf } from "~/lib/flow-in-task";
import { flowNamedIn, mayStartAFlow } from "~/lib/skill-tokens";

type FlowsRead = Pick<
  ReturnType<typeof useFlows>,
  "flows" | "listed" | "loading" | "reading" | "failed"
>;

type Asking = "own-task" | "asks" | "goes" | "unread" | "failed";

type Sent = FlowInTask["inOwnTask"];

export type LabelledStart = {
  flow: FlowSummary;
  fields: readonly FlowInput[];
  values: FormValues;
  change: (input: string, value: string) => void;
};

const NO_LABELS = {
  fields: [],
  values: {},
  chosen: [],
  changes: [],
  others: [],
} satisfies Partial<FlowInTask>;

function askingOf(
  { state, task }: TaskLabelsRead,
  {
    prompt,
    flows,
    needsLabels,
    start,
  }: {
    prompt: string;
    flows: FlowsRead;
    needsLabels: boolean;
    start: FlowInTask;
  },
): Asking {
  if (state === "read" && !task?.labels.length) {
    return "goes";
  }
  if (!flows.listed && mayStartAFlow(prompt, flows)) {
    if (flows.loading || flows.reading) {
      return "unread";
    }
    return flows.failed ? "failed" : "goes";
  }
  if (state === "loading" && needsLabels) {
    return "unread";
  }
  if (start.others.length > 0) {
    return "own-task";
  }
  return start.changes.length > 0 && task?.editable === true ? "asks" : "goes";
}

export function useFlowInTask(
  taskId: string,
  {
    prompt,
    flows,
    hostReadsTask,
  }: { prompt: string; flows: FlowsRead; hostReadsTask: boolean },
): {
  asking: Asking;
  flow: FlowSummary | null;
  changes: FlowInTask["changes"];
  others: FlowInTask["others"];
  sent: Sent;
  inOwnTask: Sent;
  labelled: LabelledStart | null;
  clear: () => () => void;
} {
  const read = useTaskLabelsRead(taskId);
  const flow = flowNamedIn(prompt, flows.flows);
  const id = `${taskId}:${flow?.id ?? ""}`;
  const fill = useFlowFill(id);
  const fills = useFlowFillActions();
  const asTyped: Sent = { prompt, inputs: null };
  const start: FlowInTask =
    flow === null
      ? { ...NO_LABELS, ...asTyped, inOwnTask: asTyped }
      : flowInTaskOf(flow, {
          prompt,
          labels: read.task?.labels ?? [],
          edited: fill.values,
          byName: !hostReadsTask,
        });
  return {
    asking: askingOf(read, {
      prompt,
      flows,
      needsLabels:
        flow !== null &&
        (start.chosen.length > 0 ||
          hasLabelOf(flow, "text") ||
          (!hostReadsTask && hasLabelOf(flow, "input"))),
      start,
    }),
    flow,
    changes: start.changes,
    others: start.others,
    sent: { prompt: start.prompt, inputs: start.inputs },
    inOwnTask: start.inOwnTask,
    labelled:
      flow === null || start.fields.length === 0
        ? null
        : {
            flow,
            fields: start.fields,
            values: start.values,
            change: (input, value) => {
              fills.change(id, {
                ...fill,
                values: { ...fill.values, [input]: value },
              });
            },
          },
    clear: () => {
      fills.clear(id);
      return () => {
        fills.change(id, fill);
      };
    },
  };
}
