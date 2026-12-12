import { ArrowLeftRight } from "lucide-react";

import {
  fixedSource,
  type MenuContext,
  type Source,
} from "~/features/command-menu/lib/sources";
import type { Space } from "~/lib/in-space";

export type SpaceChoices = {
  organisations: readonly { orgId: string; name: string }[];
  current: Space;
  insightsOf: string | null;
};

type SwitchRow = { space: Space; name: string };

const NO_ROWS: readonly SwitchRow[] = [];

function rowsOf({ organisations, current }: SpaceChoices): SwitchRow[] {
  if (organisations.length === 0) {
    return [];
  }
  return [
    { space: null, name: "Personal" },
    ...organisations.map(({ orgId, name }) => ({ space: orgId, name })),
  ].filter(({ space }) => space !== current);
}

export function switchSource({ spaces }: MenuContext): Source<SwitchRow> {
  return fixedSource({
    heading: "Switch",
    rows: rowsOf(spaces),
    resting: NO_ROWS,
    candidate: ({ name }) => ({ name: `Switch to ${name}`, context: null }),
    present: ({ row, nameMarks }) => ({
      id: `switch:${row.space ?? "personal"}`,
      icon: ArrowLeftRight,
      name: { text: `Switch to ${row.name}`, marks: nameMarks },
      context: null,
      end: null,
      disabled: false,
      faded: false,
      run: ({ switchTo }) => switchTo(row.space),
    }),
  });
}
