import type {
  InsightsCommitLoad,
  InsightsLoad,
  InsightsLoadSharing,
  InsightsRepoLoad,
} from "@repo/sdk";
import { Activity } from "lucide-react";
import type { ReactNode } from "react";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { FiguresCard } from "~/features/insights/components/figures-card";
import {
  SortedHead,
  WideCell,
  WideHead,
} from "~/features/insights/components/figures-cells";
import { InsightsNotice } from "~/features/insights/components/insights-notice";
import { MemberCell } from "~/features/insights/components/member-cell";
import { ShareBar } from "~/features/insights/components/share-bar";
import { useShowsMembers } from "~/features/insights/hooks/use-shows-members";
import { useNow } from "~/hooks/use-now";
import { formatAgo } from "~/lib/date-format";
import { formatStoredBytes, formatCount, formatPercent } from "~/lib/format";

type LoadTabProps = { load: InsightsLoad; narrowed: boolean };

type LoadFigures = Pick<
  InsightsRepoLoad,
  "cpuMedian" | "cpuPeak" | "memoryPeak"
>;

type LoadRow = {
  key: string;
  name: ReactNode;
  hours?: number;
  figures: LoadFigures;
};

const STATES: Record<InsightsLoadSharing["state"], string> = {
  shares: "Shares",
  "does-not-share": "Does not share",
  unknown: "Not known yet",
};

const SHORT_COMMIT = 7;

const PERCENT = 100;

function formatCpu(percentOfCore: number): string {
  return formatPercent(percentOfCore / PERCENT);
}

function hoursLabel(hours: number): string {
  return `${formatCount(hours)} ${hours === 1 ? "hour" : "hours"}`;
}

function detailOf({ hours, figures }: LoadRow): string {
  return [
    `peak ${formatCpu(figures.cpuPeak)}`,
    ...(hours === undefined ? [] : [hoursLabel(hours)]),
  ].join(" · ");
}

export function LoadTab({ load, narrowed }: LoadTabProps) {
  const { sharing, tasks, repos, byVersion, byCommit } = load;
  const now = useNow().getTime();
  const showsMembers = useShowsMembers();
  return (
    <div className="flex flex-col gap-4">
      {showsMembers && (
        <FiguresCard
          title="Who shares"
          description="Each member decides, on their own device, whether its load goes to the organization"
          empty={sharing.length === 0 ? "No member matches" : null}
        >
          <SharingTable rows={sharing} now={now} />
        </FiguresCard>
      )}
      {repos.length === 0 && tasks.length === 0 ? (
        <InsightsNotice
          icon={<Activity aria-hidden="true" className="size-4.5" />}
          title={narrowed ? "No load matches" : "No load yet"}
        >
          {narrowed
            ? "No load matches these filters. Try a longer period, or all repos."
            : showsMembers
              ? "When a member shares the load of their device, what the tasks of the organization take shows up here."
              : "When you share the load of this device, what your tasks take shows up here."}
        </InsightsNotice>
      ) : (
        <>
          <LoadCard
            title="Repos"
            description="100% of CPU is one core, busy the whole time"
            named="Repo"
            sorted
            rows={repos.map((row) => ({
              key: row.repo,
              name: <RepoName repo={row.repo} />,
              figures: row,
            }))}
          />
          <LoadCard
            title="Tasks"
            description="The tasks of the organization that take the most CPU"
            named="Task"
            sorted
            rows={tasks.map((row) => ({
              key: row.taskId,
              name: (
                <>
                  {row.title}
                  <div>
                    <RepoName repo={row.repo} />
                  </div>
                </>
              ),
              figures: row,
            }))}
          />
          <LoadCard
            title="By Verdikt version"
            description="What the repos take under each version of Verdikt, latest first"
            named="Version"
            rows={byVersion.map((row) => ({
              key: row.version,
              name: row.version,
              hours: row.hours,
              figures: row,
            }))}
          />
          <LoadCard
            title="By commit"
            description="What the tasks take on each commit, latest first"
            named="Commit"
            rows={byCommit.map((row) => ({
              key: row.commit,
              name: <CommitName row={row} now={now} />,
              hours: row.hours,
              figures: row,
            }))}
          />
        </>
      )}
    </div>
  );
}

function SharingTable({
  rows,
  now,
}: {
  rows: readonly InsightsLoadSharing[];
  now: number;
}) {
  return (
    <Table aria-label="Who shares">
      <TableHeader>
        <TableRow>
          <TableHead>Member</TableHead>
          <TableHead>Load</TableHead>
          <TableHead className="text-right whitespace-normal">
            Last hour received
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ memberId, name, state, lastHour }) => (
          <TableRow key={memberId}>
            <TableCell className="whitespace-normal">
              <MemberCell name={name} />
            </TableCell>
            <TableCell>
              <span
                className={state === "shares" ? "" : "text-muted-foreground"}
              >
                {STATES[state]}
              </span>
            </TableCell>
            <TableCell className="text-right">
              <span className="text-muted-foreground">
                {lastHour === null ? (
                  "None"
                ) : (
                  <time dateTime={lastHour}>
                    {formatAgo(now - Date.parse(lastHour))}
                  </time>
                )}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function RepoName({ repo }: { repo: string }) {
  return <span className="font-mono text-item-detail-muted">{repo}</span>;
}

function CommitName({ row, now }: { row: InsightsCommitLoad; now: number }) {
  return (
    <>
      <span className="font-mono">{row.commit.slice(0, SHORT_COMMIT)}</span>
      <div className="text-item-detail-muted">
        <time dateTime={row.lastSeenAt}>
          {formatAgo(now - Date.parse(row.lastSeenAt))}
        </time>
      </div>
    </>
  );
}

function LoadCard({
  title,
  description,
  named,
  sorted = false,
  rows,
}: {
  title: string;
  description: string;
  named: string;
  sorted?: boolean;
  rows: readonly LoadRow[];
}) {
  const most = Math.max(0, ...rows.map(({ figures }) => figures.cpuMedian));
  const counted = rows.some(({ hours }) => hours !== undefined);
  return (
    <FiguresCard
      title={title}
      description={description}
      empty={rows.length === 0 ? "No load matches" : null}
    >
      <Table aria-label={title}>
        <TableHeader>
          <TableRow>
            <TableHead>{named}</TableHead>
            {counted && <WideHead>Hours</WideHead>}
            {sorted ? (
              <SortedHead>Median CPU</SortedHead>
            ) : (
              <TableHead className="@xs:w-1/3">Median CPU</TableHead>
            )}
            <WideHead>Peak CPU</WideHead>
            <TableHead className="text-right whitespace-normal">
              Peak memory
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key}>
              <TableCell className="wrap-anywhere whitespace-normal">
                {row.name}
                <div className="text-item-detail-muted @2xl:hidden">
                  {detailOf(row)}
                </div>
              </TableCell>
              {counted && <WideCell>{formatCount(row.hours ?? 0)}</WideCell>}
              <TableCell>
                <ShareBar
                  count={row.figures.cpuMedian}
                  most={most}
                  format={formatCpu}
                />
              </TableCell>
              <WideCell>{formatCpu(row.figures.cpuPeak)}</WideCell>
              <TableCell className="text-right">
                {formatStoredBytes(row.figures.memoryPeak)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </FiguresCard>
  );
}
