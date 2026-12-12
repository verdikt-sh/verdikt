import type { TaskRunning, TaskRunningChanges } from "@repo/sdk";
import { create } from "zustand";

type Change = TaskRunningChanges["changes"][number];

type TaskRunningActions = {
  apply: (changes: readonly Change[]) => void;
};

type TaskRunningState = {
  readings: ReadonlyMap<string, TaskRunning>;
  actions: TaskRunningActions;
};

const useTaskRunningStore = create<TaskRunningState>()((set) => ({
  readings: new Map(),
  actions: {
    apply: (changes) => {
      if (changes.length === 0) {
        return;
      }
      set((state) => {
        const readings = new Map(state.readings);
        for (const { taskId, running } of changes) {
          readings.set(taskId, running);
        }
        return { readings };
      });
    },
  },
}));

export function useTaskRunning(taskId: string): TaskRunning | undefined {
  return useTaskRunningStore((state) => state.readings.get(taskId));
}

export function useTaskRunningActions(): TaskRunningActions {
  return useTaskRunningStore((state) => state.actions);
}
