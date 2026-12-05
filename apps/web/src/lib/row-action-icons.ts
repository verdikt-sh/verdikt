import {
  Archive,
  ArrowDownToLine,
  CheckCheck,
  CircleDot,
  Copy,
  type LucideIcon,
  Pencil,
  Pin,
  PinOff,
  Power,
  SquareArrowOutUpRight,
} from "lucide-react";

import { openInIcon } from "~/lib/open-in-icon";
import type { OpenInMenu } from "~/lib/open-in-menu";
import type { RowAction, RowActionId } from "~/lib/row-actions";

const ICONS: Record<RowActionId, LucideIcon> = {
  "open-in": SquareArrowOutUpRight,
  "open-in-finder": openInIcon("finder"),
  turn: Power,
  "turn-off": Power,
  pin: Pin,
  rename: Pencil,
  "mark-unread": CircleDot,
  "mark-comments-read": CheckCheck,
  "copy-branch": Copy,
  archive: Archive,
  "put-down": ArrowDownToLine,
};

export function rowActionIcon(
  action: RowAction,
  openIn: OpenInMenu | null,
): LucideIcon {
  const editorKind = openIn?.editorShortcutKind ?? null;
  if (action.id === "open-in" && editorKind !== null) {
    return openInIcon(editorKind);
  }
  return action.label === "Unpin" ? PinOff : ICONS[action.id];
}
