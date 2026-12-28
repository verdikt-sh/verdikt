import type { UnsentKind } from "@repo/sdk";
import {
  Activity,
  CalendarClock,
  CheckCheck,
  FileText,
  type LucideIcon,
  MessageSquare,
  SquareCheck,
  Tag,
} from "lucide-react";

const ICONS: Record<UnsentKind, LucideIcon> = {
  task: SquareCheck,
  thread: MessageSquare,
  comment: MessageSquare,
  resolution: CheckCheck,
  document: FileText,
  activity: Activity,
  automation: CalendarClock,
  label: Tag,
  "label-name": Tag,
};

export function UnsentKindIcon({ kind }: { kind: UnsentKind }) {
  const Icon = ICONS[kind];
  return (
    <Icon
      aria-hidden="true"
      className="size-3.5 shrink-0 text-muted-foreground"
    />
  );
}
