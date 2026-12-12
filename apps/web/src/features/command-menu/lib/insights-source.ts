import { ChartColumn } from "lucide-react";

import {
  fixedSource,
  type MenuContext,
  type Source,
} from "~/features/command-menu/lib/sources";

type InsightsRow = { organisation: string };

const NO_ROWS: readonly InsightsRow[] = [];

export function insightsSource({ spaces }: MenuContext): Source<InsightsRow> {
  const { insightsOf } = spaces;
  return fixedSource({
    heading: "Organization",
    rows: insightsOf === null ? NO_ROWS : [{ organisation: insightsOf }],
    resting: NO_ROWS,
    candidate: ({ organisation }) => ({
      name: "Insights",
      context: organisation,
    }),
    present: ({ row, nameMarks, contextMarks }) => ({
      id: "insights",
      icon: ChartColumn,
      name: { text: "Insights", marks: nameMarks },
      context: { text: row.organisation, marks: contextMarks },
      end: null,
      disabled: false,
      faded: false,
      run: ({ go }) => go({ to: "/insights" }),
    }),
  });
}
