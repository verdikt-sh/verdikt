import type { AutomationAgent, AutomationErrors } from "@repo/sdk";
import { create } from "zustand";

import type { TriggerDraft } from "~/features/automations/lib/trigger-draft";
import type { FormValues } from "~/lib/flow-form";

export const LAUNCH_TEXT = ":text";

export type AutomationDraft = {
  name: string | null;
  flowId: string | null;
  repoId: string | null;
  values: Readonly<Record<string, FormValues>>;
  agent: AutomationAgent | null;
  startsBy: "schedule" | "tool";
  trigger: TriggerDraft;
  cron: string;
  at: string;
  custom: boolean;
};

export type KeptDraft = {
  draft: AutomationDraft;
  errors: AutomationErrors | null;
};

type DraftActions = {
  keep: (form: string, kept: KeptDraft) => void;
  clear: (form: string) => void;
};

type DraftState = {
  drafts: Readonly<Record<string, KeptDraft | undefined>>;
  actions: DraftActions;
};

const useDraftStore = create<DraftState>()((set) => ({
  drafts: {},
  actions: {
    keep: (form, kept) => {
      set(({ drafts }) => ({ drafts: { ...drafts, [form]: kept } }));
    },
    clear: (form) => {
      set(({ drafts }) => ({ drafts: { ...drafts, [form]: undefined } }));
    },
  },
}));

export function useKeptDraft(form: string): KeptDraft | null {
  return useDraftStore((state) => state.drafts[form] ?? null);
}

export function useDraftActions(): DraftActions {
  return useDraftStore((state) => state.actions);
}
