import { create } from "zustand";

import type { FlowFill } from "~/features/new-task/lib/flow-form";

type FlowFillActions = {
  read: (flowId: string) => FlowFill;
  change: (flowId: string, fill: FlowFill) => void;
  clear: (flowId: string) => void;
  clearUnlessChanged: (flowId: string, fill: FlowFill) => void;
};

type FlowFillState = {
  fills: Readonly<Record<string, FlowFill>>;
  actions: FlowFillActions;
};

export const NO_FILL: FlowFill = { values: {}, text: "" };

const useFlowFillStore = create<FlowFillState>()((set, get) => ({
  fills: {},
  actions: {
    read: (flowId) => get().fills[flowId] ?? NO_FILL,
    change: (flowId, fill) => {
      set(({ fills }) => ({ fills: { ...fills, [flowId]: fill } }));
    },
    clear: (flowId) => {
      set(({ fills }) => ({ fills: { ...fills, [flowId]: NO_FILL } }));
    },
    clearUnlessChanged: (flowId, fill) => {
      const { actions } = get();
      if (actions.read(flowId) === fill) {
        actions.clear(flowId);
      }
    },
  },
}));

export function useFlowFill(flowId: string): FlowFill {
  return useFlowFillStore((state) => state.fills[flowId] ?? NO_FILL);
}

export function useFlowFillActions(): FlowFillActions {
  return useFlowFillStore((state) => state.actions);
}
