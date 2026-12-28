import type {
  CreatedIssue,
  HiddenValue,
  IssueFormLink,
  RenderedSection,
  Report,
  ReportDraft,
  ReportWriting,
} from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/exception-codes";
import { Fragment, useState } from "react";

import { useAnswerCommandQuestion } from "~/api/command-question.mutations";
import { ErrorLine } from "~/components/error-line";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import {
  useCreateIssue,
  useIssueFormLink,
} from "~/features/problem-report/api/problem-report.mutations";
import { HiddenValues } from "~/features/problem-report/components/hidden-values";
import { PossibleDuplicates } from "~/features/problem-report/components/possible-duplicates";
import { ReportSection } from "~/features/problem-report/components/report-section";
import { ReportTypeMenu } from "~/features/problem-report/components/report-type-menu";
import { WritingWait } from "~/features/problem-report/components/writing-wait";
import {
  editableReport,
  hasDiagnostics,
  postedReport,
} from "~/features/problem-report/lib/posted-report";
import { useConfirmDialog } from "~/hooks/use-confirm";
import {
  useAskedReport,
  useProblemReportActions,
  useReportEdits,
  useReportSending,
} from "~/hooks/use-problem-report";
import { capitalized } from "~/lib/capitalized";
import { writeClipboard } from "~/lib/clipboard";
import {
  type Message,
  type MessageCode,
  messageOf,
  MESSAGES,
} from "~/lib/messages";
import { notify, notifyWithAction } from "~/lib/notify";
import { openOutside } from "~/lib/open-outside";
import type { ProblemReportCode } from "~/lib/problem-report-messages";

export type Posting = "unknown" | "gh" | "signed-out" | "turned-off";

export type Writing = ReportWriting | { kind: "as-is" } | { kind: "pending" };

type ReviewFormProps = {
  agent: string;
  draft: ReportDraft;
  hidden: readonly HiddenValue[];
  writing: Writing;
  posting: Posting;
  onAsIs: () => void;
  onBack: () => void;
};

const TITLE_LENGTH = 256;

const POSTING_NOTES = {
  unknown: "Labels: needs-bot, from-app.",
  gh: "Labels: needs-bot, from-app.",
  "signed-out": "Sign in with gh auth login to post from here.",
  "turned-off": "Posting with gh is turned off in Settings, under Reports.",
} as const satisfies Record<Posting, string>;

const ERROR_ID = "report-error";

type Announcement = () => void;

type Sent = { announce: Announcement; url: string | null };

type SendOutcome = MessageCode | Sent;

function issueAnnouncement({ number, url }: CreatedIssue): Sent {
  return {
    url,
    announce: () => {
      notifyWithAction("REPORT.CREATED", {
        values: { number: String(number) },
        success: true,
        onAction: () => {
          openOutside(url);
        },
      });
    },
  };
}

async function continueInBrowser({
  url,
  overflow,
  pasteUnder,
}: IssueFormLink): Promise<SendOutcome> {
  if (overflow === null || pasteUnder === null) {
    openOutside(url);
    return {
      url: null,
      announce: () => {
        notify("REPORT.IN_BROWSER");
      },
    };
  }
  if (!(await writeClipboard({ text: overflow, html: null }))) {
    return "REPORT.NOT_COPIED";
  }
  openOutside(url);
  return {
    url: null,
    announce: () => {
      notify("REPORT.IN_BROWSER_PASTE", { field: pasteUnder });
    },
  };
}

function announced(announce: Announcement): void {
  try {
    announce();
  } catch (error) {
    console.error("the sent report was not announced", error);
  }
}

function isAskedText(
  { sections }: Report,
  { kind, text }: RenderedSection,
): boolean {
  return sections.some(
    (section) => section.kind === kind && section.text === text,
  );
}

function errorText(code: MessageCode): string {
  const { text, detail }: Message = messageOf(code);
  return detail === undefined ? text : `${text}. ${detail}`;
}

function notesOn(
  writing: Writing,
  { draft, asked }: { draft: ReportDraft; asked: Report | null },
): ProblemReportCode[] {
  const isWhole = asked !== null && !hasDiagnostics(asked);
  return [
    ...(hasDiagnostics(draft) || isWhole
      ? []
      : (["REPORT.DIAGNOSTICS_NOT_GATHERED"] as const)),
    ...(writing.kind === "unavailable"
      ? (["REPORT.NOT_WRITTEN"] as const)
      : []),
    ...(writing.kind === "written" && !writing.searched
      ? (["REPORT.NOT_SEARCHED"] as const)
      : []),
  ];
}

export function ReviewForm({
  agent,
  draft,
  hidden,
  writing,
  posting,
  onAsIs,
  onBack,
}: ReviewFormProps) {
  const written = writing.kind === "written" ? writing : null;
  const edits = useReportEdits();
  const sending = useReportSending();
  const { edit, write, startSending, refused, sent } =
    useProblemReportActions();
  const { report, withTitle, withType, withText } = editableReport(
    { draft, written: written?.draft ?? null },
    edits,
  );
  const posted = postedReport(report);
  const [error, setError] = useState<MessageCode | null>(null);
  const asked = useAskedReport();
  const answerQuestion = useAnswerCommandQuestion();
  const create = useCreateIssue();
  const formLink = useIssueFormLink();
  const blocked =
    sending || writing.kind === "pending" || report.title.trim() === "";

  const send = (
    post: () => Promise<SendOutcome>,
    refusalOf: (error: unknown) => MessageCode,
  ) => {
    if (blocked || !startSending()) {
      return;
    }
    setError(null);
    void post()
      .catch(refusalOf)
      .then((outcome) => {
        if (typeof outcome === "string") {
          refused();
          setError(outcome);
        } else {
          sent();
          if (asked !== null) {
            answerQuestion({
              questionId: asked.questionId,
              allowed: true,
              settled: true,
              published: outcome.url,
            });
          }
          announced(outcome.announce);
        }
      });
  };
  const createIssue = () => {
    send(
      async () => issueAnnouncement(await create.mutateAsync(posted)),
      (refusal) => exceptionCodeOf(refusal) ?? "PROBLEM_REPORT.NOT_SENT",
    );
  };
  const openBrowser = () => {
    send(
      async () => continueInBrowser(await formLink.mutateAsync(posted)),
      () => "REPORT.NOT_OPENED",
    );
  };
  const inBrowser = posting === "signed-out" || posting === "turned-off";
  const confirm = inBrowser ? openBrowser : createIssue;
  useConfirmDialog(confirm, posting !== "unknown");
  const notes = notesOn(writing, { draft, asked: asked?.report ?? null });
  const section = (of: RenderedSection) =>
    of.kind === "duplicates" ? (
      <PossibleDuplicates
        agent={agent}
        section={of}
        heading={of.headings[report.type]}
        duplicates={written?.duplicates ?? []}
        disabled={sending}
        onRemove={() => {
          edit(withText(of.kind, ""));
        }}
      />
    ) : (
      <ReportSection
        agent={agent}
        section={of}
        heading={of.headings[report.type]}
        writtenBy={
          asked !== null && isAskedText(asked.report, of) ? asked.asker : null
        }
        disabled={sending}
        onText={(text) => {
          edit(withText(of.kind, text));
          if (of.kind === "words") write(text);
        }}
      />
    );

  return (
    <>
      <div
        role="region"
        aria-label="The issue"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pt-1 pb-4"
      >
        <Card size="list" className="shrink-0">
          <div className="flex items-center gap-2 p-3">
            <ReportTypeMenu
              type={report.type}
              disabled={sending}
              onType={(type) => {
                edit(withType(type));
              }}
            />
            <Input
              aria-label="Title"
              maxLength={TITLE_LENGTH}
              value={report.title}
              disabled={sending}
              aria-invalid={report.title.trim() === ""}
              onChange={(event) => {
                edit(withTitle(event.target.value));
              }}
            />
          </div>
          {report.sections.map((of) => (
            <Fragment key={of.kind}>
              {section(of)}
              {of.kind === "words" && writing.kind === "pending" && (
                <WritingWait
                  agent={agent}
                  heading={draft.writingHeadings[report.type]}
                  onAsIs={onAsIs}
                />
              )}
            </Fragment>
          ))}
          <p className="px-3 py-2 font-mono text-detail-muted">
            {report.marker}
          </p>
        </Card>
        <Card size="snippet" className="shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <div className="min-w-0">
              <p className="text-body">
                {inBrowser
                  ? "Finished by you, in the browser"
                  : "Posted as you, with the GitHub CLI"}
              </p>
              <p className="text-note-muted">{POSTING_NOTES[posting]}</p>
              {asked !== null && (
                <p className="text-note-muted">
                  {MESSAGES["COMMAND_QUESTION.CANNOT_UNDO"].text}
                </p>
              )}
            </div>
            {!inBrowser && (
              <Button
                variant="brand-link"
                size="inline"
                disabled={blocked}
                onClick={openBrowser}
              >
                Open in the browser instead
              </Button>
            )}
          </div>
        </Card>
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t px-5 py-3">
        {error !== null && <ErrorLine id={ERROR_ID} text={errorText(error)} />}
        {notes.map((code) => (
          <p key={code} role="status" className="text-note-muted">
            {messageOf(code, { agent: capitalized(agent) }).text}
          </p>
        ))}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 pt-1">
            <HiddenValues hidden={hidden} />
          </div>
          <div className="ml-auto flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={sending}
              onClick={onBack}
            >
              Back
            </Button>
            <Button
              size="sm"
              disabled={blocked || posting === "unknown"}
              onClick={confirm}
            >
              {inBrowser ? "Open in the browser" : "Create issue"}
              <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
