import type { DeviceStorageChoices } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

function loadsOnHover({ loadOnHover }: DeviceStorageChoices): boolean {
  return loadOnHover;
}

export function useLoadsOnHover(): boolean {
  const { data } = useQuery(
    orpc.deviceStorage.choices.queryOptions({ select: loadsOnHover }),
  );
  return data === true;
}

function warmTask(taskId: string): void {
  orpc.team.warmTask.call({ taskId }).catch((error: unknown) => {
    console.warn("The documents of a task could not be loaded ahead.", error);
  });
}

export function useWarmTask(): (taskId: string) => void {
  return warmTask;
}
