import type {
  InsightsConversations,
  InsightsMemberConversations,
  InsightsRepoConversations,
} from "@repo/sdk";
import { MessagesSquare } from "lucide-react";
import type { ReactNode } from "react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { InsightsNotice } from "~/features/insights/components/insights-notice";
import { MemberCell } from "~/features/insights/components/member-cell";
import { ShareBar } from "~/features/insights/components/share-bar";
import { StatTile } from "~/features/insights/components/stat-tile";
import { useShowsMembers } from "~/features/insights/hooks/use-shows-members";
import { cn } from "~/lib/cn";
import { formatAverage, formatStoredBytes, formatCount } from "~/lib/format";

type ConversationsTabProps = {
  conversations: InsightsConversations;
  narrowed: boolean;
};

type Copied = Pick<
  InsightsMemberConversations,
  "conversations" | "tasks" | "bytes"
>;

function perTask({
  conversations,
  tasks,
}: InsightsConversations): string | undefined {
  if (tasks === 0) {
    return undefined;
  }
  const average = formatAverage(conversations / tasks);
  return `${average} ${average === "1" ? "conversation" : "conversations"} per task`;
}

export function ConversationsTab({
  conversations: found,
  narrowed,
}: ConversationsTabProps) {
  const showsMembers = useShowsMembers();
  if (found.conversations === 0) {
    return (
      <InsightsNotice
        icon={<MessagesSquare aria-hidden="true" className="size-4.5" />}
        title={narrowed ? "No conversation matches" : "No conversations yet"}
      >
        {narrowed
          ? "No conversation matches these filters. Try a longer period, or all repos."
          : "When a member's conversation with an agent is copied to the server, its figures show up here."}
      </InsightsNotice>
    );
  }
  return (
    <div className="@container flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        <StatTile
          label="Conversations"
          value={formatCount(found.conversations)}
          detail="one per session"
        />
        <StatTile
          label="Tasks"
          value={formatCount(found.tasks)}
          detail={perTask(found)}
        />
        <StatTile
          label="Copied to the server"
          value={formatStoredBytes(found.storedBytes)}
        />
        <StatTile
          label="Average size"
          value={formatStoredBytes(found.averageBytes)}
        />
      </div>
      <div className={cn("grid gap-4", showsMembers && "@4xl:grid-cols-2")}>
        {showsMembers && <MembersCard rows={found.byMember} />}
        <ReposCard rows={found.byRepo} />
      </div>
    </div>
  );
}

function MembersCard({
  rows,
}: {
  rows: readonly InsightsMemberConversations[];
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>By member</CardTitle>
        <CardDescription>
          Figures only, never what a conversation says
        </CardDescription>
      </CardHeader>
      <CardContent>
        <CopiedTable
          named="Member"
          rows={rows.map((row) => ({
            key: row.memberId,
            name: <MemberCell name={row.name} />,
            copied: row,
          }))}
        />
      </CardContent>
    </Card>
  );
}

function ReposCard({ rows }: { rows: readonly InsightsRepoConversations[] }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>By repo</CardTitle>
        <CardDescription>The repo of each conversation's task</CardDescription>
      </CardHeader>
      <CardContent>
        <CopiedTable
          named="Repo"
          rows={rows.map((row) => ({
            key: JSON.stringify(row.repo),
            name:
              row.repo === null ? (
                <span className="wrap-break-word text-muted-foreground">
                  Unknown repo
                </span>
              ) : (
                <span className="font-mono text-item-detail-muted">
                  {row.repo}
                </span>
              ),
            copied: row,
          }))}
        />
      </CardContent>
    </Card>
  );
}

function tasksOf(tasks: number): string {
  return `${formatCount(tasks)} ${tasks === 1 ? "task" : "tasks"}`;
}

function CopiedTable({
  named,
  rows,
}: {
  named: string;
  rows: readonly { key: string; name: ReactNode; copied: Copied }[];
}) {
  const most = Math.max(0, ...rows.map(({ copied }) => copied.conversations));
  return (
    <div className="@container">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{named}</TableHead>
            <TableHead className="@xs:w-2/5">Conversations</TableHead>
            <TableHead className="hidden text-right @sm:table-cell">
              Tasks
            </TableHead>
            <TableHead className="text-right">Size</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ key, name, copied }) => (
            <TableRow key={key}>
              <TableCell className="wrap-anywhere whitespace-normal">
                {name}
                <div className="text-item-detail-muted @sm:hidden">
                  {tasksOf(copied.tasks)}
                </div>
              </TableCell>
              <TableCell>
                <ShareBar count={copied.conversations} most={most} />
              </TableCell>
              <TableCell className="hidden text-right @sm:table-cell">
                {formatCount(copied.tasks)}
              </TableCell>
              <TableCell className="text-right">
                {formatStoredBytes(copied.bytes)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
