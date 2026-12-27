import type { FlowSummary } from "@repo/sdk";
import { type ReactNode, useState } from "react";

import type { useFlows } from "~/api/flow.queries";
import { useSetLabels } from "~/api/label.mutations";
import { type TaskLabelsRead, useTaskLabelsRead } from "~/api/label.queries";
import { OtherLabelDialog } from "~/features/new-task/components/other-label-dialog";
import { labelsOfPrompt, otherLabels } from "~/lib/new-task-labels";
import { notifySaveRefused } from "~/lib/notify";
import { flowNamedIn, mayStartAFlow } from "~/lib/skill-tokens";

type FlowsRead = Pick<
  ReturnType<typeof useFlows>,
  "flows" | "listed" | "loading" | "reading" | "failed"
>;

type Asking = "asks" | "goes" | "unread" | "failed";

type Answers = {
  onNewTask: (flow: FlowSummary) => void;
  onChanged: () => void;
};

function askingOf(
  { state, task }: TaskLabelsRead,
  {
    prompt,
    flows,
    sets,
    others,
  }: {
    prompt: string;
    flows: FlowsRead;
    sets: number;
    others: number;
  },
): Asking {
  if (state === "read" && (task?.editable !== true || !task.labels.length)) {
    return "goes";
  }
  if (!flows.listed && mayStartAFlow(prompt, flows)) {
    if (flows.loading || flows.reading) {
      return "unread";
    }
    return flows.failed ? "failed" : "goes";
  }
  if (state === "loading" && sets > 0) {
    return "unread";
  }
  return others > 0 ? "asks" : "goes";
}

export function useOtherLabels(
  taskId: string,
  { prompt, flows }: { prompt: string; flows: FlowsRead },
): {
  asking: Asking;
  ask: () => void;
  dialogOf: (answers: Answers) => ReactNode;
} {
  const read = useTaskLabelsRead(taskId);
  const { task } = read;
  const setLabels = useSetLabels(task?.space ?? null);
  const [asked, setAsked] = useState(false);
  const flow = flowNamedIn(prompt, flows.flows);
  const sets = flow === null ? [] : labelsOfPrompt(flow, prompt);
  const others = otherLabels(task?.labels ?? [], sets);
  const close = (): void => {
    setAsked(false);
  };
  return {
    asking: askingOf(read, {
      prompt,
      flows,
      sets: sets.length,
      others: others.next.length,
    }),
    ask: () => {
      setAsked(true);
    },
    dialogOf: ({ onNewTask, onChanged }) =>
      asked && task !== null && flow !== null ? (
        <OtherLabelDialog
          {...others}
          onClose={close}
          onNewTask={() => {
            close();
            onNewTask(flow);
          }}
          onChange={() => {
            close();
            setLabels.mutate(
              { taskId, set: others.next, remove: [] },
              {
                onSuccess: onChanged,
                onError: (error) => {
                  notifySaveRefused(error);
                },
              },
            );
          }}
        />
      ) : null,
  };
}
