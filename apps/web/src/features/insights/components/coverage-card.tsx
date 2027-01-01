import type { SendCoverage } from "@repo/sdk";
import { Check } from "lucide-react";

import { useSendRules } from "~/api/server-storage.queries";
import { useMembers } from "~/api/server.queries";
import { ShowAllToggle } from "~/components/show-all-toggle";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { useSendCoverage } from "~/features/insights/api/insights.queries";
import { StorageCard } from "~/features/insights/components/storage-card";
import { memberLabel } from "~/features/insights/lib/member-label";
import { useFirstShown } from "~/hooks/use-first-shown";
import { MESSAGES } from "~/lib/messages";
import { ruleOf, SEND_RULE_LABELS, SENT_KINDS } from "~/lib/sent-kinds";

const MEMBERS_AT_MOST = 20;

type Member = SendCoverage["members"][number];

type Coverage = Member["kinds"][number]["coverage"];

const COVERAGE_TEXTS: Record<Exclude<Coverage, "sends">, string> = {
  "does-not": "Does not send",
  "not-known": "Not known",
};

function coverageOf({ kinds }: Member, kind: string): Coverage {
  return kinds.find((one) => one.kind === kind)?.coverage ?? "not-known";
}

function CoverageMark({ coverage }: { coverage: Coverage }) {
  if (coverage !== "sends") {
    return (
      <span className="text-muted-foreground">{COVERAGE_TEXTS[coverage]}</span>
    );
  }
  return (
    <>
      <Check aria-hidden="true" className="size-3" />
      <span className="sr-only">Sends</span>
    </>
  );
}

export function CoverageCard({ orgId }: { orgId: string }) {
  const sent = useSendRules(orgId);
  const coverage = useSendCoverage(orgId);
  const own = useMembers(orgId, true).data?.members.find(({ you }) => you)?.id;
  const members = (coverage.data?.members ?? []).toSorted(
    (one, other) =>
      Number(other.memberId === own) - Number(one.memberId === own),
  );
  const { shown, toggle } = useFirstShown(members, MEMBERS_AT_MOST);
  return (
    <StorageCard
      title="Who sends what"
      description="A figure in Insights leaves out members who do not send. The other tabs say so too."
      query={{ ...coverage, isPending: coverage.isPending || sent.isPending }}
      tooOld={MESSAGES["SERVER_STORAGE.COVERAGE_TOO_OLD"].text}
      isTall
      action={<ShowAllToggle of="members" toggle={toggle} />}
      foot="“Not known”: the member's app is too old to say."
    >
      <Table aria-label="Who sends what" look="form">
        <TableHeader>
          <TableRow>
            <TableHead pinned>Kind</TableHead>
            {shown.map(({ memberId, name }) => (
              <TableHead key={memberId}>
                {memberId === own ? "You" : memberLabel(name)}
              </TableHead>
            ))}
            <TableHead>Rule</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {SENT_KINDS.map(({ kind, name }) => (
            <TableRow key={kind}>
              <th
                scope="row"
                className="sticky left-0 bg-card p-2 text-left font-normal whitespace-nowrap"
              >
                {name}
              </th>
              {shown.map((member) => (
                <TableCell key={member.memberId}>
                  <CoverageMark coverage={coverageOf(member, kind)} />
                </TableCell>
              ))}
              <TableCell>
                <span className="text-muted-foreground">
                  {sent.data === undefined
                    ? "Not known"
                    : SEND_RULE_LABELS[ruleOf(sent.data.rules, kind)]}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </StorageCard>
  );
}
