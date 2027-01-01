import type { InsightsStorageBreakdown } from "@repo/sdk";
import { useState } from "react";

import { useMembers } from "~/api/server.queries";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { useStorageBreakdown } from "~/features/insights/api/insights.queries";
import { StorageCard } from "~/features/insights/components/storage-card";
import { StoredBars } from "~/features/insights/components/stored-bars";
import { largestFirst } from "~/features/insights/lib/largest-first";
import { memberLabel } from "~/features/insights/lib/member-label";
import type { StoredBar } from "~/features/insights/lib/stored-bar";
import { MESSAGES } from "~/lib/messages";

type GroupBy = "member" | "repository" | "state";

const GROUPS: readonly { value: GroupBy; label: string }[] = [
  { value: "member", label: "Member" },
  { value: "repository", label: "Repository" },
  { value: "state", label: "Task state" },
];

const STATES: Record<
  InsightsStorageBreakdown["byTaskState"][number]["state"],
  string
> = {
  open: "Open",
  "archived-under-90-days": "Archived less than 90 days ago",
  "archived-over-90-days": "Archived over 90 days ago",
  unknown: "Tasks the server does not know",
};

const MOST_ROWS = 10;

function barsOf(
  { byMember, byRepo, byTaskState }: InsightsStorageBreakdown,
  { by, own }: { by: GroupBy; own: string | undefined },
): StoredBar[] {
  if (by === "member") {
    return byMember.map(({ memberId, name, bytes }) => ({
      key: memberId ?? "",
      name:
        memberId === null
          ? "Members who left"
          : memberId === own
            ? "You"
            : memberLabel(name),
      bytes,
    }));
  }
  if (by === "repository") {
    return byRepo.map(({ repo, bytes }) => ({
      key: repo ?? "",
      name: repo ?? "No repository",
      bytes,
    }));
  }
  return byTaskState.map(({ state, bytes }) => ({
    key: state,
    name: STATES[state],
    bytes,
  }));
}

export function BreakdownCard({ orgId }: { orgId: string }) {
  const [by, setBy] = useState<GroupBy>("member");
  const breakdown = useStorageBreakdown(orgId);
  const own = useMembers(orgId, true).data?.members.find(({ you }) => you)?.id;
  const bars =
    breakdown.data === undefined
      ? []
      : largestFirst(barsOf(breakdown.data, { by, own }), MOST_ROWS);
  return (
    <StorageCard
      title="Where it comes from"
      action={
        <RadioGroup
          layout="segments"
          aria-label="Group by"
          value={by}
          onValueChange={(picked) => {
            setBy(GROUPS.find(({ value }) => value === picked)?.value ?? by);
          }}
        >
          {GROUPS.map(({ value, label }) => (
            <RadioGroupItem key={value} variant="segment" value={value}>
              {label}
            </RadioGroupItem>
          ))}
        </RadioGroup>
      }
      query={breakdown}
      tooOld={MESSAGES["SERVER_STORAGE.BREAKDOWN_TOO_OLD"].text}
      foot="Sizes only, without what the server always keeps, such as costs and tasks. A conversation can be read by its author alone."
    >
      {bars.length === 0 ? (
        <p className="text-item-detail-muted">Nothing is stored yet.</p>
      ) : (
        <StoredBars label="Where it comes from" rows={bars} />
      )}
    </StorageCard>
  );
}
