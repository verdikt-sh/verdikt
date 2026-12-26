import { create } from "zustand";

type OrganisationTarget = { orgId: string; name: string };

export type MoveTarget =
  | OrganisationTarget
  | { orgId: null; name: string; from: OrganisationTarget };

export type MoveRequest = {
  taskId: string;
  target: MoveTarget;
  opener: HTMLElement | null;
};

type MoveRequestActions = {
  ask: (request: MoveRequest) => void;
  close: () => void;
};

type MoveRequestState = {
  request: MoveRequest | null;
  actions: MoveRequestActions;
};

const useMoveRequestStore = create<MoveRequestState>()((set) => ({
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

export function useMoveRequest(): MoveRequest | null {
  return useMoveRequestStore((state) => state.request);
}

export function useMoveRequestActions(): MoveRequestActions {
  return useMoveRequestStore((state) => state.actions);
}
