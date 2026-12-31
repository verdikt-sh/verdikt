import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { TaskRunView } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import type { FlowBed } from "@repo/core/test-utils/flow-testing";
import { expect, vi } from "vitest";

export interface RunsRereadAsTold {
  settlesOn: (check: (runs: readonly TaskRunView[]) => void) => Promise<void>;
  stop: () => Promise<void>;
}

export async function runsRereadAsTold(
  { module }: Pick<FlowBed, "module">,
  taskIds: readonly string[],
): Promise<RunsRereadAsTold> {
  const flows = module.get(FlowService);
  const held = new Map<string, TaskRunView[]>();
  const read = async (taskId: string) => {
    held.set(taskId, await flows.taskRuns([taskId]));
  };
  for (const taskId of taskIds) {
    await read(taskId);
  }
  const stopping = new AbortController();
  const following = (async () => {
    for await (const { taskId } of flows.watchRuns({
      signal: stopping.signal,
    })) {
      if (held.has(taskId)) {
        await read(taskId);
      }
    }
  })();
  return {
    settlesOn: async (check) => {
      await vi.waitFor(async () => {
        const full = await flows.taskRuns(taskIds);
        check(full);
        expect([...held.values()].flat()).toEqual(full);
      });
    },
    stop: async () => {
      stopping.abort();
      await following;
    },
  };
}
