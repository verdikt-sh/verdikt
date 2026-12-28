import type { Label } from "@repo/sdk/label";
import { create } from "zustand";

import { type DraftLabelChange, withDraftLabels } from "~/lib/new-task-labels";

type NewTaskLabelActions = {
  read: (draft: string) => readonly Label[];
  change: (draft: string, change: DraftLabelChange) => void;
  clear: (draft: string) => void;
  clearUnlessChanged: (draft: string, labels: readonly Label[]) => void;
  restore: (draft: string, labels: readonly Label[]) => void;
};

type NewTaskLabelsState = {
  drafts: Readonly<Record<string, readonly Label[]>>;
  actions: NewTaskLabelActions;
};

const NO_LABELS: readonly Label[] = [];

const useNewTaskLabelsStore = create<NewTaskLabelsState>()((set, get) => {
  const read = (draft: string): readonly Label[] =>
    get().drafts[draft] ?? NO_LABELS;
  const keep = (draft: string, labels: readonly Label[]): void => {
    set(({ drafts }) => ({ drafts: { ...drafts, [draft]: labels } }));
  };
  return {
    drafts: {},
    actions: {
      read,
      change: (draft, change) => {
        keep(draft, withDraftLabels(read(draft), change));
      },
      clear: (draft) => {
        keep(draft, NO_LABELS);
      },
      clearUnlessChanged: (draft, labels) => {
        if (read(draft) === labels) {
          keep(draft, NO_LABELS);
        }
      },
      restore: (draft, labels) => {
        if (read(draft).length === 0) {
          keep(draft, labels);
        }
      },
    },
  };
});

export function useNewTaskLabels(draft: string): readonly Label[] {
  return useNewTaskLabelsStore(({ drafts }) => drafts[draft] ?? NO_LABELS);
}

export function useNewTaskLabelActions(): NewTaskLabelActions {
  return useNewTaskLabelsStore((state) => state.actions);
}
