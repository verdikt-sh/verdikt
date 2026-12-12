import type { InsightsPeriod, InsightsStorage } from "@repo/sdk";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { DiskGauge } from "~/features/insights/components/disk-gauge";
import { KindSizes } from "~/features/insights/components/kind-sizes";
import { StoragePolicies } from "~/features/insights/components/storage-policies";
import { TotalCurve } from "~/features/insights/components/total-curve";
import { PERIODS } from "~/features/insights/lib/periods";
import { formatStoredBytes } from "~/lib/format";

type StorageTabProps = {
  storage: InsightsStorage;
  orgId: string;
  period: InsightsPeriod;
};

function growthOf(perMonth: number | null): string {
  return perMonth === null || perMonth === 0
    ? ""
    : `, about ${formatStoredBytes(Math.abs(perMonth))} ${perMonth > 0 ? "more" : "less"} each month`;
}

export function StorageTab({ storage, orgId, period }: StorageTabProps) {
  const { total, disk, perMonth, curve, kinds } = storage;
  const shown = PERIODS.find(({ value }) => value === period)?.label;
  const [first, ...later] = curve;
  const last = later.at(-1);
  return (
    <div className="@container flex flex-col gap-4">
      <div className="grid gap-4 @4xl:grid-cols-[8fr_5fr]">
        <Card size="sm">
          <CardHeader>
            <CardTitle>Total stored</CardTitle>
            <CardDescription>
              {`${shown ?? ""} · ${formatStoredBytes(total)} today${growthOf(perMonth)}`}
            </CardDescription>
            {disk === null ? null : <DiskGauge disk={disk} />}
          </CardHeader>
          {first === undefined || last === undefined ? null : (
            <CardContent>
              <TotalCurve days={curve} first={first} last={last} />
            </CardContent>
          )}
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardTitle>By kind</CardTitle>
            <CardDescription>Today</CardDescription>
          </CardHeader>
          <CardContent>
            <KindSizes kinds={kinds} />
          </CardContent>
        </Card>
      </div>
      <StoragePolicies input={{ orgId, period }} kinds={kinds} />
    </div>
  );
}
