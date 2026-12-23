import type { NotificationKind } from "@repo/sdk/notification";
import {
  CircleCheck,
  CircleX,
  Database,
  type LucideIcon,
  MessageSquare,
  Shield,
} from "lucide-react";

export const NOTIFICATION_KIND_ICONS: Record<
  NotificationKind,
  { glyph: LucideIcon; className: string }
> = {
  "reply-finished": { glyph: CircleCheck, className: "text-success" },
  "needs-you": { glyph: Shield, className: "text-warning" },
  "step-failed": { glyph: CircleX, className: "text-destructive" },
  comment: { glyph: MessageSquare, className: "text-info" },
  storage: { glyph: Database, className: "text-warning" },
};
