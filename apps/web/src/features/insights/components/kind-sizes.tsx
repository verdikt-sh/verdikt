import type { InsightsStoredKind } from "@repo/sdk";

import { Table, TableBody, TableCell, TableRow } from "~/components/ui/table";
import { ShareBar } from "~/features/insights/components/share-bar";
import { kindName } from "~/features/insights/lib/stored-kinds";
import { formatStoredBytes } from "~/lib/format";

export function KindSizes({ kinds }: { kinds: readonly InsightsStoredKind[] }) {
  const largestFirst = kinds.toSorted((one, other) => other.bytes - one.bytes);
  return (
    <div className="@container">
      <Table aria-label="By kind">
        <TableBody>
          {largestFirst.map(({ kind, bytes }) => (
            <TableRow key={kind}>
              <TableCell>{kindName(kind)}</TableCell>
              <TableCell className="@xs:w-3/5">
                <ShareBar
                  count={bytes}
                  most={largestFirst[0]?.bytes ?? 0}
                  format={formatStoredBytes}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
