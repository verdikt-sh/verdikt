import { AttentionMarks } from "~/features/sidebar/components/attention-marks";
import { useTasksAttention } from "~/features/sidebar/hooks/use-tasks-attention";
import type { TasksWaiting } from "~/features/sidebar/lib/tree-rows";

export function WaitingMarks({ waits }: { waits: TasksWaiting }) {
  return <AttentionMarks attention={useTasksAttention(waits)} />;
}
