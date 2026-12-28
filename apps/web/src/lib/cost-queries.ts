import { orpc } from "~/lib/host";

export function taskCostQuery(taskId: string) {
  return orpc.cost.ofTask.queryOptions({ input: { taskId } });
}
