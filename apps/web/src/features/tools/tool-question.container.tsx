import type { SecretSet, ToolQuestion } from "@repo/sdk";
import { useLayoutEffect, useRef, useState } from "react";

import { useRepos } from "~/api/repo.queries";
import { useShortestSecret } from "~/api/secret.queries";
import {
  useToolQuestionFeed,
  useToolQuestions,
} from "~/api/tool-question.queries";
import {
  type ToolAnswerUnderWay,
  useAnswerToolQuestion,
  useToolAnswersUnderWay,
} from "~/features/tools/api/tool-question.mutations";
import type { ToolAnswer } from "~/features/tools/components/tool-question-dialog";
import { useShownConversationId } from "~/hooks/use-shown-flow-conversation";
import { useOwnTaskId } from "~/hooks/use-task-on-screen";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { notify, notifyFailure } from "~/lib/notify";
import { notSetOf, notSetTextOf } from "~/lib/secret-refusal";

type Changed = { question: ToolQuestion; waiting: boolean };

type NotSaved = { questionId: string; result: SecretSet };

const NEW_VERSION_WITHIN_MS = 1500;

const ToolQuestionDialog = loadedComponent(
  loadedCode(
    () =>
      import("~/features/tools/components/tool-question-dialog").then(
        (module) => module.ToolQuestionDialog,
      ),
    "tool question",
  ),
);

function dialogKeyOf({ callId, ask }: ToolQuestion): string {
  return [callId, ask.kind, ask.kind === "secret" ? ask.secret : ""].join(":");
}

function leavesAtOnce(
  { ask }: ToolQuestion,
  { answer }: ToolAnswerUnderWay,
): boolean {
  return answer === "no" || ask.kind === "confirm";
}

function useShownQuestion(changed: Changed | null): {
  question: ToolQuestion | null;
  answering: boolean;
} {
  const conversationId = useShownConversationId();
  const taskId = useOwnTaskId() ?? conversationId;
  const underWay = useToolAnswersUnderWay();
  const answerTo = ({ id }: ToolQuestion) =>
    underWay.find(({ questionId }) => questionId === id);
  const open = useToolQuestions()
    .filter((question) => {
      const answer = answerTo(question);
      return (
        question.taskId === taskId &&
        (answer === undefined || !leavesAtOnce(question, answer))
      );
    })
    .toSorted((one, other) => one.askedAt.localeCompare(other.askedAt));
  const next = open.find(({ callId }) => callId === changed?.question.callId);
  if (next === undefined && changed?.waiting === true) {
    return changed.question.taskId === taskId
      ? { question: changed.question, answering: true }
      : { question: null, answering: false };
  }
  const question = next ?? open[0] ?? null;
  return {
    question,
    answering: question !== null && answerTo(question) !== undefined,
  };
}

function useFocusBefore(key: string | null) {
  const before = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (
      key !== null &&
      focused instanceof HTMLElement &&
      focused !== document.body &&
      focused.closest("[role=dialog]") === null
    ) {
      before.current = focused;
    }
  }, [key]);
  return before;
}

export function ToolQuestionContainer() {
  useToolQuestionFeed();
  const [changed, setChanged] = useState<Changed | null>(null);
  const [notSaved, setNotSaved] = useState<NotSaved | null>(null);
  const { question, answering } = useShownQuestion(changed);
  const send = useAnswerToolQuestion();
  const repos = useRepos().data?.repos;
  const shortest = useShortestSecret(notSaved !== null);
  const key = question === null ? null : dialogKeyOf(question);
  const focusBefore = useFocusBefore(key);
  if (question === null) return null;

  const waitForNewVersion = (): void => {
    const waiting = question.ask.kind !== "confirm";
    setChanged({ question, waiting });
    setTimeout(() => {
      setChanged((current) =>
        current?.question === question ? { question, waiting: false } : current,
      );
    }, NEW_VERSION_WITHIN_MS);
  };

  const answer = async (given: ToolAnswer): Promise<void> => {
    const sent = send({ questionId: question.id, ...given });
    if (sent === null) return;
    setChanged(null);
    setNotSaved(null);
    const values = { tool: question.name };
    try {
      const { outcome, notSaved: result } = await sent;
      if (outcome === "changed") {
        waitForNewVersion();
      } else if (outcome === "not-saved" && result !== null) {
        setNotSaved({ questionId: question.id, result });
      } else if (outcome === "gone" && given.answer === "yes") {
        notify(
          question.ask.kind === "secret"
            ? "TOOL.SECRET_NOT_KEPT"
            : "TOOL.QUESTION_GONE",
          values,
        );
      }
    } catch (error) {
      notifyFailure(error, { code: "TOOL.NOT_ANSWERED", values });
    }
  };

  const refused =
    notSaved?.questionId === question.id ? notSetOf(notSaved.result) : null;
  return (
    <ToolQuestionDialog
      key={key}
      question={question}
      repoName={repos?.find(({ id }) => id === question.repoId)?.name ?? null}
      answering={answering}
      changedMeanwhile={
        !answering && changed?.question.callId === question.callId
      }
      notSaved={refused === null ? null : notSetTextOf(refused, shortest)}
      focusWithoutOpener={focusBefore}
      onAnswer={(given) => {
        void answer(given);
      }}
    />
  );
}
