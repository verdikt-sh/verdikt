import type { LiveScript } from "@repo/sdk";
import { create } from "zustand";

type LiveScriptActions = {
  replace: (scripts: readonly LiveScript[]) => void;
};

type LiveScriptState = {
  scripts: readonly LiveScript[];
  actions: LiveScriptActions;
};

const useLiveScriptStore = create<LiveScriptState>()((set) => ({
  scripts: [],
  actions: {
    replace: (scripts) => {
      set({ scripts });
    },
  },
}));

export function readLiveScripts(): readonly LiveScript[] {
  return useLiveScriptStore.getState().scripts;
}

export function useLiveScriptActions(): LiveScriptActions {
  return useLiveScriptStore((state) => state.actions);
}
