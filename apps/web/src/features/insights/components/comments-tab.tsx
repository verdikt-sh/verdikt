import type {
  InsightsComments,
  InsightsDocumentComments,
  InsightsMemberComments,
} from "@repo/sdk";
import { MessageSquareText } from "lucide-react";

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
import { Delta } from "~/features/insights/components/delta";
import { InsightsNotice } from "~/features/insights/components/insights-notice";
import { MemberCell } from "~/features/insights/components/member-cell";
import { ShareBar } from "~/features/insights/components/share-bar";
import { StatTile } from "~/features/insights/components/stat-tile";
import { useShowsMembers } from "~/features/insights/hooks/use-shows-members";
import { useNow } from "~/hooks/use-now";
import { cn } from "~/lib/cn";
import { formatAgo } from "~/lib/date-format";
import { formatAverage, formatCount } from "~/lib/format";

type CommentsTabProps = { comments: InsightsComments; narrowed: boolean };

function perThread({
  threads,
  comments,
}: InsightsComments): string | undefined {
  return threads === 0
    ? undefined
    : `${formatAverage(comments / threads)} per thread`;
}

function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function CommentsTab({ comments: found, narrowed }: CommentsTabProps) {
  const showsMembers = useShowsMembers();
  if (found.threads === 0 && found.comments === 0) {
    return (
      <InsightsNotice
        icon={<MessageSquareText aria-hidden="true" className="size-4.5" />}
        title={narrowed ? "No comment matches" : "No comments yet"}
      >
        {narrowed
          ? "No comment matches these filters. Try a longer period, or all repos."
          : "When a member comments a document of a task the organization shares, it counts here."}
      </InsightsNotice>
    );
  }
  return (
    <div className="@container flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        <StatTile label="Comment threads" value={formatCount(found.threads)}>
          <Delta current={found.threads} previous={found.previousThreads} />
        </StatTile>
        <StatTile
          label="Comments"
          value={formatCount(found.comments)}
          detail={perThread(found)}
        />
        <StatTile
          label="Open threads"
          value={formatCount(found.open)}
          detail="not resolved yet"
        />
        <StatTile
          label="Documents commented"
          value={formatCount(found.documents)}
        />
      </div>
      <div
        className={cn("grid gap-4", showsMembers && "@4xl:grid-cols-[5fr_7fr]")}
      >
        {showsMembers && <MembersCard rows={found.byMember} />}
        <DocumentsCard rows={found.byDocument} />
      </div>
    </div>
  );
}

function MembersCard({ rows }: { rows: readonly InsightsMemberComments[] }) {
  const most = Math.max(0, ...rows.map(({ comments }) => comments));
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>By member</CardTitle>
        <CardDescription>Threads started and comments written</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="@container">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Member</TableHead>
                <TableHead className="@xs:w-2/5">Comments</TableHead>
                <TableHead className="text-right whitespace-normal">
                  Threads started
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.memberId}>
                  <TableCell className="wrap-anywhere whitespace-normal">
                    <MemberCell name={row.name} />
                  </TableCell>
                  <TableCell>
                    <ShareBar count={row.comments} most={most} />
                  </TableCell>
                  <TableCell className="text-right">
                    {formatCount(row.threads)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function DocumentsCard({
  rows,
}: {
  rows: readonly InsightsDocumentComments[];
}) {
  const now = useNow().getTime();
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>By document</CardTitle>
        <CardDescription>The documents people discuss the most</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="@container">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Document</TableHead>
                <TableHead className="hidden @md:table-cell">Repo</TableHead>
                <TableHead className="text-right">Threads</TableHead>
                <TableHead className="text-right">Open</TableHead>
                <TableHead className="text-right">Last</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <DocumentRow
                  key={`${row.taskId}/${row.path}`}
                  row={row}
                  now={now}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function DocumentRow({
  row,
  now,
}: {
  row: InsightsDocumentComments;
  now: number;
}) {
  const { path, taskTitle, repo, threads, open, lastAt } = row;
  return (
    <TableRow>
      <TableCell className="wrap-anywhere whitespace-normal">
        <div>{fileNameOf(path)}</div>
        <div className="text-item-detail-muted">{taskTitle}</div>
        <div className="font-mono text-item-detail-muted @md:hidden">
          {repo}
        </div>
      </TableCell>
      <TableCell className="hidden @md:table-cell">
        <span className="font-mono text-item-detail-muted">{repo}</span>
      </TableCell>
      <TableCell className="text-right">{formatCount(threads)}</TableCell>
      <TableCell className="text-right">{formatCount(open)}</TableCell>
      <TableCell className="text-right">
        <time dateTime={lastAt} className="text-muted-foreground">
          {formatAgo(now - Date.parse(lastAt))}
        </time>
      </TableCell>
    </TableRow>
  );
}
