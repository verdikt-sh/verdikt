import type {
  HiddenValue,
  Preferences,
  Report,
  ReportDraft,
  ReportWriter,
} from "@repo/sdk";
import { useState } from "react";

import { usePreferences } from "~/api/preference.queries";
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
import { focusedElement } from "~/features/problem-report/lib/focused-element";
import {
  hasDiagnostics,
  postedReport,
} from "~/features/problem-report/lib/posted-report";
import {
  useProblemReportActions,
  useReportAnchor,
  useReportedFailure,
  useReportedScreen,
  useReportedSession,
  useReportIsEdited,
  useReportOpener,
  useReportSending,
  useReportStep,
  useReportWords,
} from "~/hooks/use-problem-report";
import { messageOf } from "~/lib/messages";
import { REPORT_BUTTON_ID } from "~/lib/problem-report-ask";

const CORNER = 16;

function returnsTo(opener: HTMLElement | null): opener is HTMLElement {
  return opener?.isConnected === true && opener !== document.body;
}

function reportButton(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`#${REPORT_BUTTON_ID}`);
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
  return writer === "claude" && draft !== null ? postedReport(draft) : null;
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

export function ReportFlow() {
  const step = useReportStep();
  const words = useReportWords();
  const sessionId = useReportedSession();
  const failure = useReportedFailure();
  const screen = useReportedScreen();
  const clicked = useReportAnchor();
  const opener = useReportOpener();
  const edited = useReportIsEdited();
  const sending = useReportSending();
  const { write, goTo, discardEdits } = useProblemReportActions();
  const [reviewed, setReviewed] = useState<string | null>(null);
  const diagnostics = useReportDiagnostics({ sessionId, failure, screen });
  const tracker = useReportTracker();
  const draft = useReportDraft(
    reviewed === null || diagnostics.isPending
      ? null
      : { words: reviewed, diagnostics: diagnostics.data?.text ?? null },
  );
  const preferences = usePreferences();
  const [chosenWriter, setChosenWriter] = useState<ReportWriter | null>(null);
  const writer = chosenWriter ?? preferences.data?.reportWriter ?? "as-is";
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
    if (focusedElement() === null) {
      (returnsTo(opener) ? opener : reportButton())?.focus();
    }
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
            {preferences.data !== undefined && (
              <WrittenBy writer={writer} onWriter={setChosenWriter} />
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
            draft={draft.data}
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
