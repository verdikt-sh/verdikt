import type { FlowDetail, LocalChanges, LocalFile } from "@repo/sdk";
import { useState } from "react";

import { useDiscardLocal } from "~/api/flow.mutations";
import { useFlowChanges } from "~/api/flow.queries";
import { PageSection } from "~/components/app-shell/page";
import { ScriptLines } from "~/components/script-lines";
import { Card } from "~/components/ui/card";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import {
  DiscardFilesButton,
  notifyKept,
} from "~/features/flows/components/discard-files-dialog";
import {
  ComparisonGraph,
  FlowChangesState,
  OpenSessionLink,
} from "~/features/flows/components/flow-changes";
import { FlowProblem } from "~/features/flows/components/flow-problem";
import { useNow } from "~/hooks/use-now";
import { formatAgo } from "~/lib/date-format";
import { baseRefLabel } from "~/lib/flow-change";
import { hasLocalCopy, isLocalDraft } from "~/lib/flow-launch-from";
import { stepCountOf } from "~/lib/flow-node";
import { formatChange } from "~/lib/format";
import { notifyFailure } from "~/lib/notify";

const CHANGE_LABELS = {
  changed: "changed",
  new: "new",
  deleted: "deleted",
} as const satisfies Record<LocalFile["change"], string>;

type View = "graph" | "text";

const VIEWS = [
  { view: "graph", label: "Graph" },
  { view: "text", label: "Text diff" },
] as const satisfies readonly { view: View; label: string }[];

function countsOf(file: LocalFile): string {
  if (file.change !== "changed" || file.diff === null) {
    return CHANGE_LABELS[file.change];
  }
  const counts = [
    file.diff.added > 0 ? formatChange(file.diff.added) : null,
    file.diff.removed > 0 ? formatChange(-file.diff.removed) : null,
  ].filter((count) => count !== null);
  return counts.length > 0 ? counts.join(" ") : CHANGE_LABELS.changed;
}

function CheckResult({ changes }: { changes: LocalChanges }) {
  return changes.problem === null ? (
    <span className="text-note-muted">
      Flow check passed · {stepCountOf(changes.stepCount)}
    </span>
  ) : (
    <span className="text-note-muted text-destructive">Flow check failed</span>
  );
}

function FileDiff({ file }: { file: LocalFile }) {
  if (file.diff === null) {
    return (
      <p className="px-4 py-3 text-note-muted">
        {file.change === "deleted"
          ? `${file.path} is deleted in your working tree.`
          : `${file.path} has no text to show.`}
      </p>
    );
  }
  return (
    <div className="flex max-h-96 min-h-0 flex-col">
      <ScriptLines label={file.path} content="" diff={file.diff} />
    </div>
  );
}

function ViewTabs({
  view,
  onView,
}: {
  view: View;
  onView: (view: View) => void;
}) {
  return (
    <SegmentedControl size="label" aria-label="View" className="self-start">
      {VIEWS.map((each) => (
        <SegmentedControlItem
          key={each.view}
          type="button"
          size="label"
          aria-current={each.view === view ? "page" : undefined}
          onClick={() => {
            onView(each.view);
          }}
        >
          {each.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

function ChangesGraph({ flow }: { flow: FlowDetail }) {
  return (
    <div className="px-4 pb-3">
      <FlowChangesState flowId={flow.id}>
        {(changes) => (
          <ComparisonGraph flowId={flow.id} changes={changes} side="base" />
        )}
      </FlowChangesState>
    </div>
  );
}

function LastChangeLine({ flowId }: { flowId: string }) {
  const now = useNow().getTime();
  const last = useFlowChanges(flowId).changes?.lastChange ?? null;
  if (last === null) {
    return null;
  }
  return (
    <>
      <p className="mr-auto text-note-muted">
        From the last Change this flow ·{" "}
        {formatAgo(now - Date.parse(last.askedAt))}
      </p>
      <OpenSessionLink last={last} />
    </>
  );
}

export function DiscardLocalButton({
  flow,
  label,
}: {
  flow: FlowDetail;
  label: string;
}) {
  const discard = useDiscardLocal();
  const listed = flow.localChanges?.files ?? [];
  const files = listed.filter((file) => file.discarded);
  if (files.length === 0) {
    return null;
  }
  return (
    <DiscardFilesButton
      label={label}
      title={`Discard the local changes to ${flow.token}?`}
      description={() =>
        files.length === listed.length
          ? "These files go back to the base ref. This can't be undone."
          : "These files go back to the base ref; the files marked left as is do not change. This can't be undone."
      }
      files={files}
      pending={discard.isPending}
      onDiscard={(asked) => {
        discard.mutate(
          { id: flow.id, files: asked },
          {
            onSuccess: notifyKept,
            onError: (error) => {
              notifyFailure(error, "FLOW.LOCAL_NOT_DISCARDED");
            },
          },
        );
      }}
    />
  );
}

export function LocalChangesCard({ flow }: { flow: FlowDetail }) {
  const changes = flow.localChanges;
  const [chosen, setChosen] = useState<string | null>(null);
  const [chosenView, setView] = useState<View | null>(null);
  if (changes === null || changes.files.length === 0 || isLocalDraft(flow)) {
    return null;
  }
  const shown =
    changes.files.find((file) => file.path === chosen) ?? changes.files[0];
  const stepsMayDiffer = changes.files.some(({ path }) => path === flow.path);
  const view = chosenView ?? (stepsMayDiffer ? "graph" : "text");
  const base = baseRefLabel(flow);
  return (
    <PageSection
      title="Local changes"
      titleRole="heading"
      description={`not pushed · differs from ${base}`}
      action={<CheckResult changes={changes} />}
    >
      <Card edge="border" size="list">
        <div className="flex flex-col gap-3 px-4 py-3">
          <SegmentedControl
            size="label"
            aria-label="Files"
            className="max-h-40 flex-wrap self-start overflow-y-auto"
          >
            {changes.files.map((file) => (
              <SegmentedControlItem
                key={file.path}
                type="button"
                size="label"
                title={file.path}
                className="max-w-full"
                aria-current={file.path === shown?.path ? "page" : undefined}
                onClick={() => {
                  setChosen(file.path);
                  setView("text");
                }}
              >
                <span className="min-w-0 truncate font-mono">{file.path}</span>
                <span className="ml-1.5 shrink-0 text-detail-muted">
                  {file.discarded
                    ? countsOf(file)
                    : `${countsOf(file)} · left as is`}
                </span>
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          <ViewTabs view={view} onView={setView} />
        </div>
        {view === "graph" ? (
          <ChangesGraph flow={flow} />
        ) : (
          shown !== undefined && <FileDiff file={shown} />
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3">
          <LastChangeLine flowId={flow.id} />
          {hasLocalCopy(flow) && (
            <DiscardLocalButton flow={flow} label="Discard local changes" />
          )}
        </div>
      </Card>
      {changes.problemDetail !== null && (
        <div className="mt-4">
          <FlowProblem problem={changes.problemDetail} />
        </div>
      )}
    </PageSection>
  );
}
