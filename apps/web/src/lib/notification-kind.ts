import type { NotificationKind } from "@repo/sdk/notification";
import {
  CircleCheck,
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
  comment: { glyph: MessageSquare, className: "text-info" },
  storage: { glyph: Database, className: "text-warning" },
};
