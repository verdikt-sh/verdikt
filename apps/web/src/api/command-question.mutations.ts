import { useMutation } from "@tanstack/react-query";

import { useCommandQuestionActions } from "~/hooks/use-command-questions";
import { orpc } from "~/lib/host";
import { messageOf } from "~/lib/messages";
import { notify, notifyFailure } from "~/lib/notify";

type Answer = {
  questionId: string;
  allowed: boolean;
  hidden?: string;
  settled?: boolean;
  published?: string | null;
};

export function useAnswerCommandQuestion(): (answer: Answer) => void {
  const { answering, notAnswered } = useCommandQuestionActions();
  const { mutate } = useMutation({
    mutationKey: orpc.commandQuestion.answer.mutationKey(),
    mutationFn: ({
      hidden,
      settled = false,
      published = null,
      ...answer
    }: Answer) =>
      orpc.commandQuestion.answer.call({
        ...answer,
        hidden: hidden ?? null,
        settled,
        published,
      }),
    onMutate: ({ questionId }) => {
      answering(questionId);
    },
    onSuccess: ({ outcome, message }, { allowed }) => {
      if (outcome === "failed") {
        notify("COMMAND_QUESTION.FAILED", {
          cause: message ?? messageOf("UNEXPECTED").text,
        });
      } else if (outcome === "gone" && allowed) {
        notify("COMMAND_QUESTION.GONE");
      }
    },
    onError: (error, { questionId }) => {
      notAnswered(questionId);
      notifyFailure(error, "COMMAND_QUESTION.NOT_ANSWERED");
    },
  });
  return mutate;
}
