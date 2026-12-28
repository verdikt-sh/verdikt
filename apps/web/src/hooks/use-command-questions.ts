import type { CommandQuestion } from "@repo/sdk";
import { create } from "zustand";

import {
  type CommandQuestionPlace,
  isAskedAt,
} from "~/lib/command-question-place";

type CommandQuestionActions = {
  replace: (questions: readonly CommandQuestion[]) => void;
  answering: (questionId: string) => void;
  notAnswered: (questionId: string) => void;
};

type CommandQuestionState = {
  questions: readonly CommandQuestion[];
  answered: readonly string[];
  actions: CommandQuestionActions;
};

const useCommandQuestionStore = create<CommandQuestionState>()((set) => ({
  questions: [],
  answered: [],
  actions: {
    replace: (questions) => {
      set(({ answered }) => ({
        questions,
        answered: answered.filter((id) =>
          questions.some((question) => question.id === id),
        ),
      }));
    },
    answering: (questionId) => {
      set(({ answered }) => ({ answered: [...answered, questionId] }));
    },
    notAnswered: (questionId) => {
      set(({ answered }) => ({
        answered: answered.filter((id) => id !== questionId),
      }));
    },
  },
}));

export function useCommandQuestion(
  place: CommandQuestionPlace,
): CommandQuestion | null {
  return useCommandQuestionStore(
    ({ questions, answered }) =>
      questions.find(
        ({ id, owner }) => isAskedAt(owner, place) && !answered.includes(id),
      ) ?? null,
  );
}

export function useCommandQuestionActions(): CommandQuestionActions {
  return useCommandQuestionStore((state) => state.actions);
}
