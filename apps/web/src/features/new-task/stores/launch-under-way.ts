import type { StartCheck } from "@repo/sdk";
import { create } from "zustand";

import type { SessionArrival } from "~/features/new-task/lib/session-arrival";
import type { StartAnswers } from "~/lib/start-check";

export type Departure = { arrival: SessionArrival; answers: StartAnswers };

export type StartQuestion = Departure & {
  check: StartCheck;
  changedMeanwhile: boolean;
};

type LaunchUnderWayActions = {
  shown: () => StartQuestion | null;
  ask: (question: StartQuestion | null) => void;
  hold: (arrival: SessionArrival) => boolean;
  release: (arrival: SessionArrival) => void;
  leave: () => void;
};

type LaunchUnderWayState = {
  underWay: SessionArrival | null;
  question: StartQuestion | null;
  actions: LaunchUnderWayActions;
};

const useLaunchUnderWayStore = create<LaunchUnderWayState>()((set, get) => ({
  underWay: null,
  question: null,
  actions: {
    shown: () => get().question,
    ask: (question) => {
      set({ question });
    },
    hold: (arrival) => {
      const { underWay } = get();
      if (underWay !== null && underWay !== arrival) {
        return false;
      }
      set({ underWay: arrival });
      return true;
    },
    release: (arrival) => {
      const { underWay, question } = get();
      if (underWay === arrival && question === null) {
        set({ underWay: null });
      }
    },
    leave: () => {
      get().question?.arrival.refused.restore();
      set({ underWay: null, question: null });
    },
  },
}));

export function useStartQuestion(): StartQuestion | null {
  return useLaunchUnderWayStore((state) => state.question);
}

export function useIsLaunchUnderWay(): boolean {
  return useLaunchUnderWayStore((state) => state.underWay !== null);
}

export function useLaunchUnderWayActions(): LaunchUnderWayActions {
  return useLaunchUnderWayStore((state) => state.actions);
}
