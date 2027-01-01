import type { InsightsPeriod, InsightsStorage } from "@repo/sdk";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { BreakdownCard } from "~/features/insights/components/breakdown-card";
import { CoverageCard } from "~/features/insights/components/coverage-card";
import { FilterSelect } from "~/features/insights/components/filter-select";
import { StoredBars } from "~/features/insights/components/stored-bars";
import { TotalCurve } from "~/features/insights/components/total-curve";
import { largestFirst } from "~/features/insights/lib/largest-first";
import { PERIODS } from "~/features/insights/lib/periods";
import { formatStoredBytes } from "~/lib/format";
import { kindName } from "~/lib/stored-kinds";

const MOST_KINDS = 5;

type StorageTabProps = {
  storage: InsightsStorage;
  orgId: string;
  period: InsightsPeriod;
  onPeriod: (period: InsightsPeriod) => void;
};

function growthOf(perMonth: number | null): string {
  return perMonth === null || perMonth === 0
    ? ""
    : `, about ${formatStoredBytes(Math.abs(perMonth))} ${perMonth > 0 ? "more" : "less"} each month`;
}

export function StorageTab({
  storage,
  orgId,
  period,
  onPeriod,
}: StorageTabProps) {
  return (
    <div className="@container mx-auto flex w-full max-w-270 flex-col gap-4 pt-2">
      <div className="grid gap-4 @4xl:grid-cols-[8fr_5fr]">
        <TotalCard storage={storage} period={period} onPeriod={onPeriod} />
        <KindsCard storage={storage} />
      </div>
      <CoverageCard orgId={orgId} />
      <BreakdownCard orgId={orgId} />
    </div>
  );
}

function TotalCard({
  storage: { total, disk, perMonth, curve },
  period,
  onPeriod,
}: Omit<StorageTabProps, "orgId">) {
  const shown = PERIODS.find(({ value }) => value === period)?.label ?? "";
  const [first, ...later] = curve;
  const last = later.at(-1);
  return (
    <Card size="sm">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>Total stored</CardTitle>
            <CardDescription>
              {`${shown} · ${formatStoredBytes(total)} today${growthOf(perMonth)}`}
            </CardDescription>
          </div>
          <FilterSelect
            label="Period"
            value={period}
            choices={PERIODS}
            onChoose={(value) => {
              onPeriod(
                PERIODS.find((known) => known.value === value)?.value ?? period,
              );
            }}
          />
        </div>
      </CardHeader>
      <CardContent>
        {first === undefined || last === undefined ? null : (
          <TotalCurve days={curve} first={first} last={last} />
        )}
        {disk === null ? null : (
          <p className="pt-2 text-intro-muted">
            {`${formatStoredBytes(disk.free)} free on the server's disk of ${formatStoredBytes(disk.total)}`}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function KindsCard({
  storage: { kinds, fixedKinds },
}: Pick<StorageTabProps, "storage">) {
  const stored = largestFirst(
    [...kinds, ...fixedKinds].map(({ kind, bytes }) => ({
      key: kind,
      name: kindName(kind),
      bytes,
    })),
    MOST_KINDS,
  );
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>By kind</CardTitle>
        <CardDescription>Today</CardDescription>
      </CardHeader>
      <CardContent>
        {stored.length === 0 ? (
          <p className="text-item-detail-muted">Nothing is stored yet.</p>
        ) : (
          <StoredBars label="By kind" rows={stored} />
        )}
      </CardContent>
    </Card>
  );
}
