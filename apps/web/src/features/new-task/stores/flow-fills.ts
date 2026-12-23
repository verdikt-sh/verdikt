import { create } from "zustand";

import type { FormValues } from "~/features/new-task/lib/flow-form";

export type FlowFill = { values: FormValues; text: string };

type FlowFillActions = {
  change: (flowId: string, fill: FlowFill) => void;
  clear: (flowId: string) => void;
};

type FlowFillState = {
  fills: Readonly<Record<string, FlowFill>>;
  actions: FlowFillActions;
};

export const NO_FILL: FlowFill = { values: {}, text: "" };

const useFlowFillStore = create<FlowFillState>()((set) => ({
  fills: {},
  actions: {
    change: (flowId, fill) => {
      set(({ fills }) => ({ fills: { ...fills, [flowId]: fill } }));
    },
    clear: (flowId) => {
      set(({ fills }) => ({ fills: { ...fills, [flowId]: NO_FILL } }));
    },
  },
}));

export function useFlowFill(flowId: string): FlowFill {
  return useFlowFillStore((state) => state.fills[flowId] ?? NO_FILL);
}

export function useFlowFillActions(): FlowFillActions {
  return useFlowFillStore((state) => state.actions);
}
