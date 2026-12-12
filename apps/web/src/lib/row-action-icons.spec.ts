import { Play, Power } from "lucide-react";
import { expect, it } from "vitest";

import { rowActionIcon } from "~/lib/row-action-icons";
import type { RowAction } from "~/lib/row-actions";

function turn(label: string): RowAction {
  return { id: "turn", label, shortcut: null, disabled: false, detail: null };
}

it("shows Play for Turn on and Power for Turn off", () => {
  expect(rowActionIcon(turn("Turn on"), null)).toBe(Play);
  expect(rowActionIcon(turn("Turn off"), null)).toBe(Power);
});
