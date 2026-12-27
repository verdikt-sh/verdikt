import type { CommandQuestion } from "@repo/sdk";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useAnswerCommandQuestion } from "~/api/command-question.mutations";
import { StatusDot } from "~/components/status-glyph";
import { Banner } from "~/components/ui/banner";
import { CommandQuestionReview } from "~/features/task-work/components/command-question-review";
import { useCommandQuestion } from "~/hooks/use-command-questions";
import { useProblemReportActions } from "~/hooks/use-problem-report";
import { useShortcut } from "~/hooks/use-shortcut";
import type { CommandQuestionPlace } from "~/lib/command-question-place";
import {
  commandQuestionNote,
  commandQuestionTitle,
} from "~/lib/command-question-text";
import { focusedElement } from "~/lib/focused-element";
import { SESSION_STATUS_LOOK } from "~/lib/session-status";
import { focusTerminalOf } from "~/lib/terminal-focus";

const TOO_SOON_MS = 400;

function useJustShown(): boolean {
  const [justShown, setJustShown] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => {
      setJustShown(false);
    }, TOO_SOON_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  return justShown;
}

export function CommandQuestionBar({ place }: { place: CommandQuestionPlace }) {
  const question = useCommandQuestion(place);
  return question === null ? null : (
    <AskedQuestion
      key={question.id}
      question={question}
      sessionId={place.kind === "session" ? place.sessionId : null}
    />
  );
}

function AskedQuestion({
  question,
  sessionId,
}: {
  question: CommandQuestion;
  sessionId: string | null;
}) {
  const answer = useAnswerCommandQuestion();
  const report = useProblemReportActions();
  const justShown = useJustShown();
  const [reviewing, setReviewing] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const { shown, hidden } = question;
  const title = commandQuestionTitle(question);
  const plain = shown === null && hidden === null;
  const note = commandQuestionNote(question, {
    detailed: shown === null || shown.kind === "scripts",
  });
  const close = (): void => {
    setReviewing(false);
  };
  const answerWith = (allowed: boolean, typed?: string): void => {
    close();
    answer({
      questionId: question.id,
      allowed,
      ...(typed === undefined ? {} : { hidden: typed }),
    });
  };
  const toTerminal = (): void => {
    if (sessionId !== null) {
      focusTerminalOf(sessionId);
    }
  };
  const leave = useEffectEvent((shownBar: HTMLDivElement | null) => {
    if (shownBar?.contains(focusedElement()) === true) {
      queueMicrotask(toTerminal);
    }
  });
  useLayoutEffect(() => {
    const shownBar = bar.current;
    return () => {
      leave(shownBar);
    };
  }, []);
  useShortcut("answer-question", () => {
    bar.current?.querySelector("button")?.focus();
  });
  const answerInBar = (allowed: boolean): void => {
    answerWith(allowed);
    toTerminal();
  };
  const goOn = (): void => {
    if (plain) {
      answerInBar(true);
    } else if (shown?.kind === "report") {
      report.review({
        questionId: question.id,
        report: shown.report,
        asker: question.asker,
        opener: focusedElement(),
        toSession: toTerminal,
      });
    } else {
      setReviewing(true);
    }
  };
  return (
    <>
      <div ref={bar} className="contents">
        <Banner
          tone="warning"
          role="alert"
          edge="bottom"
          fit="wrap"
          icon={
            <StatusDot
              aria-hidden="true"
              tone={SESSION_STATUS_LOOK["needs-input"].role}
            />
          }
          title={title}
          {...(note === undefined ? {} : { note })}
          actions={[
            {
              label: "Deny",
              outlined: false,
              disabled: justShown,
              onClick: () => {
                answerInBar(false);
              },
            },
            {
              label: plain ? "Allow" : "Review",
              outlined: true,
              disabled: justShown,
              onClick: goOn,
            },
          ]}
        />
      </div>
      {reviewing ? (
        <CommandQuestionReview
          shown={shown}
          hidden={hidden}
          title={title}
          note={commandQuestionNote(question, { detailed: hidden !== null })}
          onAllow={(typed) => {
            answerWith(true, typed);
          }}
          onDeny={() => {
            answerWith(false);
          }}
          onClose={close}
          focusWithoutOpener={{ current: { focus: toTerminal } }}
        />
      ) : null}
    </>
  );
}
