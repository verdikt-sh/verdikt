import type { FlowRun, RunMerge, UnmarkedConflict } from "@repo/sdk";
import { TriangleAlert } from "lucide-react";

import { Banner } from "~/components/ui/banner";
import { useLeaveOut } from "~/hooks/use-leave-out";
import { useVersionChoice } from "~/hooks/use-version-choice";
import { formatCount, formatNames } from "~/lib/format";
import {
  conflictText,
  type OpenChoice,
  openChoiceOf,
  versionOffers,
} from "~/lib/merge-choice";
import { messageOf } from "~/lib/messages";

type MergeAt = { runId: string; seq: number };

type BannerActions = NonNullable<
  React.ComponentProps<typeof Banner>["actions"]
>;

export function VersionChoiceBanner({
  run: { runId, seq, conflict },
  merge,
}: {
  run: Pick<FlowRun, "runId" | "seq" | "conflict">;
  merge: RunMerge | null;
}) {
  const { leaving, leaveOut } = useLeaveOut();
  const open = merge === null ? null : openChoiceOf(merge);
  if (conflict === null || merge === null || open === null) {
    return null;
  }
  if (seq !== conflict.seq && seq !== merge.agent?.seq) {
    return null;
  }
  const at = { runId, seq: conflict.seq };
  const { lane } = open;
  const leaves = conflict.leavable
    ? [
        {
          label: `Leave ${lane} out`,
          busy: leaving,
          onClick: () => {
            leaveOut({ ...at, lane });
          },
        },
      ]
    : [];
  const rows = open.waiting.map((conflicted) => (
    <FileChoice
      key={`${lane}:${conflicted.path}:${String(conflicted.edited)}`}
      at={at}
      lane={lane}
      conflict={conflicted}
      alone={open.of === 1}
      more={open.of === 1 ? leaves : []}
    />
  ));
  return open.of === 1 ? (
    rows
  ) : (
    <section
      aria-label="Versions to choose"
      className="flex max-h-1/2 shrink-0 flex-col overflow-y-auto"
    >
      <ChoicesHeading open={open} actions={leaves} />
      {rows}
    </section>
  );
}

function ChoicesHeading({
  open: { of, waiting },
  actions,
}: {
  open: OpenChoice;
  actions: BannerActions;
}) {
  const { text, detail } = messageOf("FLOW_STEP.MERGE_CHOICES", {
    chosen: formatCount(of - waiting.length),
    count: formatCount(of),
  });
  return (
    <Banner
      tone="warning"
      fit="wrap"
      role="status"
      icon={<TriangleAlert aria-hidden="true" />}
      title={text}
      detail={detail}
      actions={actions}
    />
  );
}

function FileChoice({
  at,
  lane,
  conflict,
  alone,
  more,
}: {
  at: MergeAt;
  lane: string;
  conflict: UnmarkedConflict;
  alone: boolean;
  more: BannerActions;
}) {
  const { choosing, choose } = useVersionChoice();
  const { path, names } = conflict;
  const banner = (
    <Banner
      tone={alone ? "warning" : "muted"}
      fit="wrap"
      {...(alone ? { role: "status" as const } : {})}
      icon={alone ? <TriangleAlert aria-hidden="true" /> : null}
      title={conflictText(lane, conflict)}
      actions={[
        ...versionOffers(lane, conflict).map(({ version, label }) => ({
          label,
          outlined: true,
          busy: choosing === version,
          disabled: choosing !== null,
          onClick: () => {
            choose({ ...at, lane, path, version });
          },
        })),
        ...more,
      ]}
    />
  );
  return alone ? (
    banner
  ) : (
    <section aria-label={formatNames(names)}>{banner}</section>
  );
}
