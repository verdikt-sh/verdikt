import type { RunAgainView } from "@repo/sdk";
import { create } from "zustand";

export type NewTaskRequest = {
  taskId: string;
  flowId: string;
  token: string;
  start: RunAgainView["newTask"];
};

type NewTaskRequestActions = {
  ask: (request: NewTaskRequest) => void;
  close: () => void;
};

type NewTaskRequestState = {
  request: NewTaskRequest | null;
  actions: NewTaskRequestActions;
};

const useNewTaskRequestStore = create<NewTaskRequestState>()((set) => ({
  request: null,
  actions: {
    ask: (request) => {
      set({ request });
    },
    close: () => {
      set({ request: null });
    },
  },
}));

export function useNewTaskRequest(): NewTaskRequest | null {
  return useNewTaskRequestStore((state) => state.request);
}

export function useNewTaskRequestActions(): NewTaskRequestActions {
  return useNewTaskRequestStore((state) => state.actions);
}
