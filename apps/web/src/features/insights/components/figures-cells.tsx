import { ArrowDown } from "lucide-react";
import type { ReactNode } from "react";

import { TableCell, TableHead } from "~/components/ui/table";

export function SortedHead({ children }: { children: string }) {
  return (
    <TableHead aria-sort="descending" className="@xs:w-1/3">
      <span className="inline-flex items-center gap-1">
        {children}
        <ArrowDown aria-hidden="true" className="size-3.5" />
      </span>
    </TableHead>
  );
}

export function WideHead({ children }: { children: string }) {
  return (
    <TableHead className="hidden text-right @2xl:table-cell">
      {children}
    </TableHead>
  );
}

export function WideCell({ children }: { children: ReactNode }) {
  return (
    <TableCell className="hidden text-right @2xl:table-cell">
      {children}
    </TableCell>
  );
}
