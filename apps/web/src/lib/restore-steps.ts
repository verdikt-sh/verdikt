import type { RestoreFailureCause, RestoreRun, RestoreStep } from "@repo/sdk";

import { type MessageCode, messageOf } from "~/lib/messages";
import { baseName } from "~/lib/missing-worktree";
import { formatCount } from "~/lib/number-format";

export type RestoreStepState = "done" | "now" | "next" | "failed";

type RestoreDetailPart = { text: string; code: boolean };

export type RestoreStepView = {
  step: RestoreStep;
  state: RestoreStepState;
  label: string;
  detail: RestoreDetailPart[] | null;
};

const ORDER: readonly RestoreStep[] = [
  "worktree",
  "documents",
  "launch",
  "resume",
];

const LABELS: Readonly<Record<RestoreStep, { now: string; done: string }>> = {
  worktree: { now: "Recreating the worktree", done: "Worktree recreated" },
  documents: { now: "Putting the documents back", done: "Documents put back" },
  launch: { now: "Running launch", done: "launch passed" },
  resume: { now: "Resuming the conversation", done: "Conversation resumed" },
};

const NEW_WORKTREE = {
  now: "Creating a new worktree",
  done: "New worktree created",
} as const;

const CHECKOUT_STEPS: ReadonlySet<RestoreStep> = new Set([
  "worktree",
  "resume",
]);

const CHECKOUT_LABELS = {
  now: "Going back to your checkout",
  done: "Back in your checkout",
} as const;

const CAUSES: Readonly<Record<RestoreFailureCause, MessageCode>> = {
  "path-occupied": "WORKTREE.PATH_TAKEN",
  "branch-elsewhere": "RESTORE.BRANCH_ELSEWHERE",
  "branch-missing": "RESTORE.BRANCH_MISSING",
  "branch-unavailable": "WORKTREE.BRANCH_UNAVAILABLE",
  "locked-by-other": "RESTORE.LOCKED_BY_OTHER",
  "repo-missing": "WORKTREE.REPO_MISSING",
  "base-missing": "WORKTREE.BASE_MISSING",
  "git-missing": "GIT.MISSING",
  "git-too-old": "GIT.TOO_OLD",
  "timed-out": "WORKTREE.TIMED_OUT",
  "uncommitted-not-put-back": "RESTORE.UNCOMMITTED_NOT_PUT_BACK",
  "documents-on-server": "RESTORE.DOCUMENTS_ON_SERVER",
  "flow-not-back": "RESTORE.FLOW_NOT_BACK",
  interrupted: "RESTORE.INTERRUPTED",
  unknown: "RESTORE.UNKNOWN",
};

const CHECKOUT_CAUSES: typeof CAUSES = {
  ...CAUSES,
  "timed-out": "RESTORE.CHECKOUT_UNKNOWN",
  unknown: "RESTORE.CHECKOUT_UNKNOWN",
};
const SHORT_COMMIT_LENGTH = 10;

const FILES_NAMED = 5;

const PLURAL = new Intl.PluralRules("en");

export function restoreStepLabel(
  step: RestoreStep,
  onCheckout: boolean,
): string {
  return onCheckout && step === "worktree"
    ? CHECKOUT_LABELS.now
    : LABELS[step].now;
}

export function shortCommit(commit: string): string {
  return commit.slice(0, SHORT_COMMIT_LENGTH);
}

export function namedFiles(paths: readonly string[]): string {
  const more = paths.length - FILES_NAMED;
  return more > 0
    ? `${paths.slice(0, FILES_NAMED).join(", ")} and ${formatCount(more)} more`
    : paths.join(", ");
}

function code(text: string): RestoreDetailPart {
  return { text, code: true };
}

function prose(text: string): RestoreDetailPart {
  return { text, code: false };
}

function documentsDetail({
  count,
  folder,
}: RestoreRun["documents"]): RestoreDetailPart[] | null {
  if (folder === "") {
    return null;
  }
  if (count === null) {
    return [code(folder)];
  }
  const word = PLURAL.select(count) === "one" ? "document" : "documents";
  return [prose(`${formatCount(count)} ${word} in `), code(folder)];
}

function worktreeDetail({
  kind,
  worktree,
}: RestoreRun): RestoreDetailPart[] | null {
  if (worktree.shown === "") {
    return null;
  }
  return kind === "new-worktree"
    ? [code(worktree.shown), prose(" · from "), code(baseName(worktree.base))]
    : [code(worktree.shown), prose(" · on "), code(worktree.branch)];
}

function detailOf(
  step: RestoreStep,
  { run, sessionTitle }: { run: RestoreRun; sessionTitle: string | null },
): RestoreDetailPart[] | null {
  switch (step) {
    case "worktree":
      return worktreeDetail(run);
    case "documents":
      return documentsDetail(run.documents);
    case "launch":
      return [
        code(
          run.port === null
            ? ".verdikt/launch.sh"
            : `.verdikt/launch.sh · VERDIKT_PORT=${run.port}`,
        ),
      ];
    case "resume":
      return sessionTitle === null ? null : [prose(sessionTitle)];
  }
}

function stateOf(
  at: number,
  { current, failed }: { current: number; failed: boolean },
) {
  if (at < current) {
    return "done";
  }
  if (at > current) {
    return "next";
  }
  return failed ? "failed" : "now";
}

function failureText(
  { cause, detail }: NonNullable<RestoreRun["failure"]>,
  { branch, causes }: { branch: string; causes: typeof CAUSES },
): string {
  return cause === "branch-missing" && detail !== null
    ? messageOf("RESTORE.BRANCH_MISSING_KEPT", {
        branch,
        commit: shortCommit(detail),
      }).text
    : messageOf(causes[cause], { path: detail ?? "" }).text;
}

function labelsOf(
  step: RestoreStep,
  { kind, onCheckout }: { kind: RestoreRun["kind"]; onCheckout: boolean },
): { now: string; done: string } {
  if (step !== "worktree") {
    return LABELS[step];
  }
  if (onCheckout) {
    return CHECKOUT_LABELS;
  }
  return kind === "new-worktree" ? NEW_WORKTREE : LABELS[step];
}

function labelOf(
  { now, done }: { now: string; done: string },
  state: RestoreStepState,
): string {
  switch (state) {
    case "done":
      return done;
    case "now":
      return `${now}…`;
    case "next":
    case "failed":
      return now;
  }
}

export function restoreStepsOf(
  run: RestoreRun,
  {
    sessionTitle,
    onCheckout,
  }: { sessionTitle: string | null; onCheckout: boolean },
): RestoreStepView[] {
  const current = ORDER.indexOf(run.step);
  const failure = run.failure;
  const causes = onCheckout ? CHECKOUT_CAUSES : CAUSES;
  const steps = ORDER.filter(
    (step) =>
      !onCheckout ||
      CHECKOUT_STEPS.has(step) ||
      (failure !== null && step === run.step),
  );
  return steps.map((step) => {
    const state = stateOf(ORDER.indexOf(step), {
      current,
      failed: failure !== null,
    });
    const detail =
      state === "failed" && failure !== null
        ? [prose(failureText(failure, { branch: run.worktree.branch, causes }))]
        : detailOf(step, { run, sessionTitle });
    return {
      step,
      state,
      label: labelOf(labelsOf(step, { kind: run.kind, onCheckout }), state),
      detail,
    };
  });
}
