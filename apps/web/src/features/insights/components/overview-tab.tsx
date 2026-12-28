import type {
  InsightsDay,
  InsightsFriction,
  InsightsOverview,
  InsightsUsedSkill,
} from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Table, TableBody, TableCell, TableRow } from "~/components/ui/table";
import { DayBars } from "~/features/insights/components/day-bars";
import { Delta } from "~/features/insights/components/delta";
import { FrictionsTable } from "~/features/insights/components/frictions-table";
import { ShareBar } from "~/features/insights/components/share-bar";
import { SkillName } from "~/features/insights/components/skill-name";
import { StatTile } from "~/features/insights/components/stat-tile";
import { cn } from "~/lib/cn";
import { formatStoredBytes, formatCount } from "~/lib/format";
import type { InsightsTab } from "~/lib/insights-search";

type Tile = keyof InsightsOverview["tiles"];

const DAY_MS = 24 * 60 * 60 * 1000;

const TILES: readonly { tile: Tile; label: string }[] = [
  { tile: "skillUses", label: "Skill uses" },
  { tile: "flowStarts", label: "Flow runs" },
  { tile: "frictions", label: "Frictions" },
  { tile: "conversations", label: "Conversations" },
  { tile: "comments", label: "Comments" },
];

function isWeekly(days: readonly InsightsDay[]): boolean {
  const [before, last] = days.slice(-2);
  return (
    before !== undefined &&
    last !== undefined &&
    Date.parse(last.day) - Date.parse(before.day) > DAY_MS
  );
}

export function OverviewTab({ overview }: { overview: InsightsOverview }) {
  const { tiles, perDay, topSkills, latestFrictions, stored } = overview;
  return (
    <div className="@container flex flex-col gap-4">
      <div
        className={cn(
          "grid grid-cols-2 gap-3 @lg:grid-cols-3",
          stored === null ? "@3xl:grid-cols-5" : "@4xl:grid-cols-6",
        )}
      >
        {TILES.map(({ tile, label }) => (
          <StatTile
            key={tile}
            label={label}
            value={formatCount(tiles[tile].current)}
          >
            <Delta {...tiles[tile]} />
          </StatTile>
        ))}
        {stored === null ? null : (
          <StatTile
            label="Stored on the server"
            value={formatStoredBytes(stored.bytes)}
            detail={
              stored.disk === null
                ? undefined
                : `of ${formatStoredBytes(stored.disk.total)} on its disk`
            }
          />
        )}
      </div>
      <div className="grid gap-4 @4xl:grid-cols-[8fr_5fr]">
        <UsesCard days={perDay} />
        <TopSkillsCard rows={topSkills} />
      </div>
      <LatestFrictionsCard rows={latestFrictions} />
    </div>
  );
}

function UsesCard({ days }: { days: readonly InsightsDay[] }) {
  const weekly = isWeekly(days);
  const title = weekly ? "Skill uses per week" : "Skill uses per day";
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>Every caller: person, flow and agent</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="@container">
          <DayBars label={title} days={days} weekly={weekly} />
        </div>
      </CardContent>
    </Card>
  );
}

function TabLink({ tab, children }: { tab: InsightsTab; children: string }) {
  return (
    <Link
      from="/insights"
      to="/insights"
      search={(search) => ({ ...search, tab })}
      replace
      className="rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {children}
    </Link>
  );
}

function TopSkillsCard({ rows }: { rows: readonly InsightsUsedSkill[] }) {
  const most = Math.max(0, ...rows.map(({ uses }) => uses));
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <TabLink tab="skills">Most used skills</TabLink>
        </CardTitle>
        <CardDescription>In the period</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="@container">
          {rows.length === 0 ? (
            <p className="text-item-detail-muted">No skill use in the period</p>
          ) : (
            <Table aria-label="Most used skills">
              <TableBody>
                {rows.map(({ skill, level, uses }) => (
                  <TableRow key={`${level}/${skill}`}>
                    <TableCell className="whitespace-normal">
                      <SkillName skill={skill} level={level} />
                    </TableCell>
                    <TableCell className="@xs:w-1/2">
                      <ShareBar count={uses} most={most} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function LatestFrictionsCard({ rows }: { rows: readonly InsightsFriction[] }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <TabLink tab="frictions">Latest frictions</TabLink>
        </CardTitle>
        <CardDescription>The full list is in Frictions</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-item-detail-muted">No friction in the period</p>
        ) : (
          <FrictionsTable rows={rows} />
        )}
      </CardContent>
    </Card>
  );
}
