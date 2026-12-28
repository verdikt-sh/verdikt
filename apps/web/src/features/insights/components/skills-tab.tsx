import type { InsightsFlow, InsightsSkill, InsightsSkills } from "@repo/sdk";
import { Workflow } from "lucide-react";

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
import { ShareBar } from "~/features/insights/components/share-bar";
import { SkillName } from "~/features/insights/components/skill-name";
import { useShowsMembers } from "~/features/insights/hooks/use-shows-members";
import { formatCount, formatPercent } from "~/lib/format";

type SkillsTabProps = { skills: InsightsSkills; narrowed: boolean };

function callersOf({ byPerson, byFlow, byAgent }: InsightsSkill): string {
  return [
    `${formatCount(byPerson)} by a person`,
    `${formatCount(byFlow)} by a flow`,
    ...(byAgent === 0 ? [] : [`${formatCount(byAgent)} by the agent`]),
  ].join(" · ");
}

export function SkillsTab({ skills: found, narrowed }: SkillsTabProps) {
  const { skills, flows } = found;
  if (skills.length === 0 && flows.length === 0) {
    return (
      <InsightsNotice
        icon={<Workflow aria-hidden="true" className="size-4.5" />}
        title={narrowed ? "No skill use matches" : "No skill uses yet"}
      >
        {narrowed
          ? "No skill use matches these filters. Try a longer period, or every level and caller."
          : "When a task of the organization uses a skill of a repo, it counts here."}
      </InsightsNotice>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <FiguresCard
        title="Skills"
        description="Personal skills never leave the device. A dash means no agent told it picked the skill by itself: not every agent does."
        empty={skills.length === 0 ? "No skill use matches" : null}
      >
        <SkillsTable rows={skills} />
      </FiguresCard>
      <FiguresCard
        title="Flows"
        description="One run per start of a flow"
        empty={flows.length === 0 ? "No flow matches" : null}
      >
        <FlowsTable rows={flows} />
      </FiguresCard>
    </div>
  );
}

function SkillsTable({ rows }: { rows: readonly InsightsSkill[] }) {
  const most = Math.max(0, ...rows.map(({ uses }) => uses));
  const showsMembers = useShowsMembers();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Skill</TableHead>
          <SortedHead>Uses</SortedHead>
          {showsMembers && (
            <TableHead className="text-right">Members</TableHead>
          )}
          <WideHead>By a person</WideHead>
          <WideHead>By a flow</WideHead>
          <WideHead>By the agent</WideHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={`${row.level}/${row.skill}`}>
            <TableCell className="whitespace-normal">
              <SkillName skill={row.skill} level={row.level} />
              <div className="text-item-detail-muted @2xl:hidden">
                {callersOf(row)}
              </div>
            </TableCell>
            <TableCell>
              <ShareBar count={row.uses} most={most} />
            </TableCell>
            {showsMembers && (
              <TableCell className="text-right">
                {formatCount(row.members)}
              </TableCell>
            )}
            <WideCell>{formatCount(row.byPerson)}</WideCell>
            <WideCell>{formatCount(row.byFlow)}</WideCell>
            <WideCell>
              {row.byAgent === 0 ? (
                <span className="text-muted-foreground">–</span>
              ) : (
                formatCount(row.byAgent)
              )}
            </WideCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function FlowsTable({ rows }: { rows: readonly InsightsFlow[] }) {
  const most = Math.max(0, ...rows.map(({ starts }) => starts));
  const showsMembers = useShowsMembers();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Flow</TableHead>
          <WideHead>Steps</WideHead>
          <SortedHead>Runs</SortedHead>
          {showsMembers && <WideHead>Members</WideHead>}
          <TableHead className="text-right whitespace-normal">
            Reached the last step
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ flow, steps, starts, members, reachedLast }) => (
          <TableRow key={flow}>
            <TableCell className="whitespace-normal">
              <span className="font-mono wrap-anywhere">{flow}</span>
            </TableCell>
            <WideCell>
              {steps === null ? (
                <span className="text-muted-foreground">Unknown</span>
              ) : (
                formatCount(steps)
              )}
            </WideCell>
            <TableCell>
              <ShareBar count={starts} most={most} />
            </TableCell>
            {showsMembers && <WideCell>{formatCount(members)}</WideCell>}
            <TableCell className="text-right">
              {formatPercent(reachedLast / starts)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
