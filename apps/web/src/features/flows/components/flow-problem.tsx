import type { FlowProblemDetail, ProblemPlace, SourceLine } from "@repo/sdk";
import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { PageSection } from "~/components/app-shell/page";
import { Card } from "~/components/ui/card";
import { InlineCode } from "~/components/ui/inline-code";
import { cn } from "~/lib/cn";

const FIX_THE_FILE = "Fix the file: the steps come back on their own.";
const FIX_TO_LAUNCH = "The flow cannot be launched until this is fixed.";
const PUSH_THE_FIX = "Your local changes fix it, once they are pushed.";
const DELETE_ONE =
  "Delete one of these files: the steps come back on their own.";

function Reason({ text }: { text: string }) {
  return text
    .split("`")
    .map((part, index) =>
      index % 2 === 1 ? (
        <InlineCode key={`${String(index)}-${part}`}>{part}</InlineCode>
      ) : (
        part
      ),
    );
}

function whereOf(file: string, place: ProblemPlace): string {
  const { line, column } = place;
  return column === null
    ? `${file} · line ${String(line)}`
    : `${file} · line ${String(line)}, column ${String(column)}`;
}

function LineText({ line }: { line: SourceLine }) {
  if (line.mark === null) {
    return line.text;
  }
  return (
    <>
      {line.text.slice(0, line.mark.start)}
      <span className="underline decoration-destructive decoration-wavy underline-offset-3">
        {line.text.slice(line.mark.start, line.mark.end)}
      </span>
      {line.text.slice(line.mark.end)}
    </>
  );
}

function Excerpt({ file, place }: { file: string; place: ProblemPlace }) {
  return (
    <ol
      aria-label={`Lines of ${file}`}
      className="overflow-x-auto bg-code py-2 font-mono text-detail"
    >
      {place.excerpt.map((line) => {
        const at = line.number === place.line;
        return (
          <li
            key={line.number}
            aria-current={at ? "true" : undefined}
            className={cn(
              "grid grid-cols-[1.75rem_minmax(0,1fr)] gap-2 px-3",
              at && "bg-destructive/10",
            )}
          >
            <span
              className={cn(
                "text-right text-muted-foreground tabular-nums",
                at && "text-destructive",
              )}
            >
              {line.number}
            </span>
            <span className="whitespace-pre">
              <LineText line={line} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Where({
  file,
  files,
  place,
}: Pick<FlowProblemDetail, "files" | "place"> & { file: string }) {
  if (place !== null) {
    return (
      <p className="font-mono text-detail-muted">{whereOf(file, place)}</p>
    );
  }
  return files.map((each) => (
    <p key={each} className="font-mono text-detail-muted">
      {each}
    </p>
  ));
}

function adviceOf({
  problem,
  stepsShown,
  fixedLocally,
}: {
  problem: FlowProblemDetail;
  stepsShown: boolean;
  fixedLocally: boolean;
}): string {
  if (fixedLocally) {
    return PUSH_THE_FIX;
  }
  if (problem.files.length > 1) {
    return DELETE_ONE;
  }
  return stepsShown ? FIX_TO_LAUNCH : FIX_THE_FILE;
}

export function FlowProblem({
  problem,
  stepsShown,
  fixedLocally = false,
  fix = null,
}: {
  problem: FlowProblemDetail;
  stepsShown: boolean;
  fixedLocally?: boolean;
  fix?: ReactNode;
}) {
  const [file = ""] = problem.files;
  return (
    <PageSection title="Problem">
      <Card tone="destructive" edge="border" size="snippet">
        <div className="flex gap-2 border-b border-destructive/20 px-3 py-2.5">
          <CircleAlert
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0 text-destructive"
          />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-item">
              <Reason text={problem.reason} />
            </p>
            <Where file={file} files={problem.files} place={problem.place} />
          </div>
        </div>
        {problem.place !== null && (
          <Excerpt file={file} place={problem.place} />
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-destructive/20 px-3 py-2">
          <p className="text-note-muted">
            {adviceOf({ problem, stepsShown, fixedLocally })}
          </p>
          {fix}
        </div>
      </Card>
    </PageSection>
  );
}
