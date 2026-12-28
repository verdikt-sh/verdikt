import type {
  HiddenValue,
  Preferences,
  Report,
  ReportDraft,
  ReportDraftInput,
  ReportWriter,
} from "@repo/sdk";
import { useState } from "react";

import { usePreferences } from "~/api/preference.queries";
import { useReportWriterAgent } from "~/api/report-writer.queries";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import {
  useReportDiagnostics,
  useReportDraft,
  useReportTracker,
  useReportWriting,
} from "~/features/problem-report/api/problem-report.queries";
import { AttachedList } from "~/features/problem-report/components/attached-list";
import { KeptEdits } from "~/features/problem-report/components/kept-edits";
import { ReportPopover } from "~/features/problem-report/components/report-popover";
import { ReviewDialog } from "~/features/problem-report/components/review-dialog";
import {
  type Posting,
  ReviewForm,
  type Writing,
} from "~/features/problem-report/components/review-form";
import { WrittenBy } from "~/features/problem-report/components/written-by";
import {
  hasDiagnostics,
  postedReport,
} from "~/features/problem-report/lib/posted-report";
import {
  useAskedReport,
  useProblemReportActions,
  useReportAnchor,
  useReportedFailure,
  useReportedScreen,
  useReportedSession,
  useReportIsEdited,
  useReportOpener,
  useReportSending,
  useReportSessionFocus,
  useReportStep,
  useReportWords,
} from "~/hooks/use-problem-report";
import { focusedElement } from "~/lib/focused-element";
import { messageOf } from "~/lib/messages";
import { REPORT_BUTTON_ID } from "~/lib/problem-report-ask";

const CORNER = 16;

const AN_AGENT = "an agent";

type Asked = ReturnType<typeof useAskedReport>;

function returnsTo(opener: HTMLElement | null): opener is HTMLElement {
  return opener?.isConnected === true && opener !== document.body;
}

function reportButton(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`#${REPORT_BUTTON_ID}`);
}

function returnFocusTo(
  opener: HTMLElement | null,
  toSession: (() => void) | null,
): void {
  if (focusedElement() !== null) {
    return;
  }
  if (toSession !== null && !returnsTo(opener)) {
    toSession();
    return;
  }
  (returnsTo(opener) ? opener : reportButton())?.focus();
}

function reportAnchor(clicked: DOMRect | null): DOMRect {
  const rect = clicked ?? reportButton()?.getBoundingClientRect();
  return rect !== undefined && rect.width > 0 && rect.top < window.innerHeight
    ? rect
    : new DOMRect(CORNER, window.innerHeight - CORNER, 0, 0);
}

function distinct(hidden: readonly HiddenValue[]): HiddenValue[] {
  return hidden.filter(
    ({ kind, value }, index) =>
      value === null ||
      hidden.findIndex(
        (other) => other.kind === kind && other.value === value,
      ) === index,
  );
}

function hiddenIn(
  draft: ReportDraft,
  {
    diagnostics,
    writing,
  }: { diagnostics: readonly HiddenValue[]; writing: Writing },
): HiddenValue[] {
  return distinct([
    ...(hasDiagnostics(draft) ? diagnostics : []),
    ...draft.hidden,
    ...(writing.kind === "written" ? writing.hidden : []),
  ]);
}

function postingOf(
  preferences: Preferences | null,
  { isPending, data }: ReturnType<typeof useReportTracker>,
): Posting {
  if (preferences?.reportPostsWithGh === false) {
    return "turned-off";
  }
  if (isPending) {
    return "unknown";
  }
  return data?.signedIn === true ? "gh" : "signed-out";
}

function writingOf(
  asked: Report | null,
  { data, isError }: ReturnType<typeof useReportWriting>,
): Writing {
  if (asked === null) {
    return { kind: "as-is" };
  }
  return isError ? { kind: "unavailable" } : (data ?? { kind: "pending" });
}

function reportToWrite(
  writer: ReportWriter,
  draft: ReportDraft | null,
): Report | null {
  return writer === "agent" && draft !== null ? postedReport(draft) : null;
}

function draftAsked(draft: ReportDraft, asked: Asked): ReportDraft {
  return asked === null
    ? draft
    : {
        ...draft,
        title: asked.report.title,
        type: asked.report.type,
        sections: draft.sections.map((section) => ({
          ...section,
          text: textIn(asked.report, section.kind) ?? section.text,
        })),
      };
}

function textIn(
  { sections }: Report,
  of: Report["sections"][number]["kind"],
): string | null {
  return sections.find(({ kind }) => kind === of)?.text ?? null;
}

function startOf(
  asked: Asked,
  words: string,
): { reviewed: string | null; writer: ReportWriter | null } {
  return asked === null
    ? { reviewed: null, writer: null }
    : { reviewed: words, writer: "as-is" };
}

function DraftWait({
  failed,
  onBack,
}: {
  failed: boolean;
  onBack: () => void;
}) {
  return (
    <div className="flex min-h-40 flex-col justify-between gap-4 px-5 pb-3">
      {failed ? (
        <ErrorLine
          id="report-not-drafted"
          text={Object.values(messageOf("REPORT.NOT_DRAFTED")).join(". ")}
        />
      ) : (
        <LoadingIndicator />
      )}
      <Button variant="ghost" size="sm" className="self-end" onClick={onBack}>
        Back
      </Button>
    </div>
  );
}

function toDraft({
  reviewed,
  asked,
  gathered: { data, isPending },
}: {
  reviewed: string | null;
  asked: Asked;
  gathered: ReturnType<typeof useReportDiagnostics>;
}): ReportDraftInput | null {
  if (reviewed === null) {
    return null;
  }
  if (asked !== null) {
    return {
      words: reviewed,
      diagnostics: textIn(asked.report, "diagnostics"),
    };
  }
  return isPending
    ? null
    : { words: reviewed, diagnostics: data?.text ?? null };
}

export function ReportFlow() {
  const step = useReportStep();
  const words = useReportWords();
  const sessionId = useReportedSession();
  const failure = useReportedFailure();
  const screen = useReportedScreen();
  const clicked = useReportAnchor();
  const opener = useReportOpener();
  const toSession = useReportSessionFocus();
  const edited = useReportIsEdited();
  const sending = useReportSending();
  const { write, goTo, discardEdits } = useProblemReportActions();
  const asked = useAskedReport();
  const start = startOf(asked, words);
  const [reviewed, setReviewed] = useState(start.reviewed);
  const diagnostics = useReportDiagnostics(
    asked === null ? { sessionId, failure, screen } : null,
  );
  const tracker = useReportTracker();
  const draft = useReportDraft(
    toDraft({ reviewed, asked, gathered: diagnostics }),
  );
  const preferences = usePreferences();
  const [chosenWriter, setChosenWriter] = useState(start.writer);
  const agent = useReportWriterAgent();
  const agentName = agent?.shortLabel ?? AN_AGENT;
  const writer =
    agent === null
      ? "as-is"
      : (chosenWriter ?? preferences.data?.reportWriter ?? "as-is");
  const toWrite =
    step === "review" ? reportToWrite(writer, draft.data ?? null) : null;
  const writing = writingOf(toWrite, useReportWriting(toWrite));
  const close = () => {
    goTo("closed");
  };
  const back = () => {
    if (draft.isError) setReviewed(null);
    goTo("describe");
  };
  const returnFocus = () => {
    returnFocusTo(opener, toSession);
  };

  return (
    <>
      <ReportPopover
        open={step === "describe"}
        anchor={() => reportAnchor(clicked)}
        words={words}
        details={
          <>
            <AttachedList
              diagnostics={diagnostics.data ?? null}
              failed={diagnostics.isError}
              session={sessionId !== null}
              actions={preferences.data?.reportAttachesActions ?? false}
            />
            {preferences.data !== undefined && agent && (
              <WrittenBy
                agent={agentName}
                writer={writer}
                onWriter={setChosenWriter}
              />
            )}
            {edited && <KeptEdits onDiscard={discardEdits} />}
          </>
        }
        onWords={write}
        onReview={() => {
          setReviewed(words);
          goTo("review");
        }}
        onClose={close}
        onReturnFocus={returnFocus}
      />
      <ReviewDialog
        open={step === "review"}
        sending={sending}
        onClose={close}
        onReturnFocus={returnFocus}
      >
        {draft.data === undefined ? (
          <DraftWait failed={draft.isError} onBack={back} />
        ) : (
          <ReviewForm
            agent={agentName}
            draft={draftAsked(draft.data, asked)}
            hidden={hiddenIn(draft.data, {
              diagnostics: diagnostics.data?.hidden ?? [],
              writing,
            })}
            writing={writing}
            posting={postingOf(preferences.data ?? null, tracker)}
            onAsIs={() => {
              setChosenWriter("as-is");
            }}
            onBack={back}
          />
        )}
      </ReviewDialog>
    </>
  );
}
