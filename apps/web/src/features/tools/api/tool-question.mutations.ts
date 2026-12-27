import type { AnswerToolQuestionInput, ToolQuestionAnswered } from "@repo/sdk";
import {
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { toolQuestionsQuery } from "~/lib/tool-question-queries";

export type ToolAnswerUnderWay = Pick<
  AnswerToolQuestionInput,
  "questionId" | "answer"
>;

function isAnswer(variables: unknown): variables is AnswerToolQuestionInput {
  return (
    typeof variables === "object" &&
    variables !== null &&
    "questionId" in variables
  );
}

export function useToolAnswersUnderWay(): readonly ToolAnswerUnderWay[] {
  return useMutationState({
    filters: { mutationKey: orpc.tool.answer.mutationKey(), status: "pending" },
    select: ({ state: { variables } }) =>
      isAnswer(variables)
        ? { questionId: variables.questionId, answer: variables.answer }
        : null,
  }).filter((answer) => answer !== null);
}

export function useAnswerToolQuestion(): (
  input: AnswerToolQuestionInput,
) => Promise<ToolQuestionAnswered> | null {
  const queryClient = useQueryClient();
  const { mutateAsync, reset } = useMutation({
    mutationKey: orpc.tool.answer.mutationKey(),
    mutationFn: (input: AnswerToolQuestionInput) =>
      orpc.tool.answer.call(input),
    gcTime: 0,
    onSuccess: ({ outcome }, { questionId }) => {
      if (outcome === "not-saved") return;
      queryClient.setQueryData(
        toolQuestionsQuery().queryKey,
        (list) =>
          list && {
            questions: list.questions.filter(({ id }) => id !== questionId),
          },
      );
    },
  });
  return (input) => {
    const isUnderWay = queryClient.isMutating({
      mutationKey: orpc.tool.answer.mutationKey(),
      predicate: ({ state: { variables } }) =>
        isAnswer(variables) && variables.questionId === input.questionId,
    });
    const isOpen = queryClient
      .getQueryData(toolQuestionsQuery().queryKey)
      ?.questions.some(({ id }) => id === input.questionId);
    return isUnderWay > 0 || isOpen !== true
      ? null
      : mutateAsync(input).finally(reset);
  };
}
