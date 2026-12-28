import type { InsightsFriction } from "@repo/sdk";

import { InlineCode } from "~/components/ui/inline-code";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { MemberCell } from "~/features/insights/components/member-cell";
import { useShowsMembers } from "~/features/insights/hooks/use-shows-members";
import { useNow } from "~/hooks/use-now";
import { formatAgo } from "~/lib/date-format";

const CODE = /`([^`]+)`/u;

export function FrictionsTable({
  rows,
}: {
  rows: readonly InsightsFriction[];
}) {
  const now = useNow().getTime();
  const showsMembers = useShowsMembers();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Friction</TableHead>
          <TableHead className="hidden @2xl:table-cell">Repo</TableHead>
          {showsMembers && (
            <TableHead className="hidden @2xl:table-cell">Member</TableHead>
          )}
          <TableHead className="text-right">When</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((friction) => (
          <FrictionRow
            key={`${friction.memberId}/${friction.id}`}
            friction={friction}
            now={now}
            showsMembers={showsMembers}
          />
        ))}
      </TableBody>
    </Table>
  );
}

function FrictionRow({
  friction,
  now,
  showsMembers,
}: {
  friction: InsightsFriction;
  now: number;
  showsMembers: boolean;
}) {
  const { sentence, taskTitle, repo, memberName, at } = friction;
  return (
    <TableRow>
      <TableCell className="wrap-anywhere whitespace-normal">
        <Sentence text={sentence} />
        {taskTitle !== null && (
          <div className="text-item-detail-muted">{taskTitle}</div>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 @2xl:hidden">
          <span className="font-mono text-item-detail-muted">{repo}</span>
          {showsMembers && <MemberCell name={memberName} />}
        </div>
      </TableCell>
      <TableCell className="hidden @2xl:table-cell">
        <span className="font-mono text-item-detail-muted">{repo}</span>
      </TableCell>
      {showsMembers && (
        <TableCell className="hidden @2xl:table-cell">
          <MemberCell name={memberName} />
        </TableCell>
      )}
      <TableCell className="text-right align-top @2xl:align-middle">
        <time dateTime={at} className="text-muted-foreground">
          {formatAgo(now - Date.parse(at))}
        </time>
      </TableCell>
    </TableRow>
  );
}

function Sentence({ text }: { text: string }) {
  let offset = 0;
  return text.split(CODE).map((part, index) => {
    const key = offset;
    offset += part.length + 1;
    return index % 2 === 1 ? <InlineCode key={key}>{part}</InlineCode> : part;
  });
}
