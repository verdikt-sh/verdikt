import type { Notification, NotificationKind } from "@repo/sdk/notification";
import {
  CircleCheck,
  CircleX,
  Database,
  type LucideIcon,
  MessageSquare,
  Shield,
  X,
} from "lucide-react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { useCountdown } from "~/features/notifications/hooks/use-countdown";
import { cn } from "~/lib/cn";

export const BANNER_DURATION_MS = 5000;

const ACTION_LABELS: Record<NotificationKind, string> = {
  "reply-finished": "Open session",
  "needs-you": "Review",
  "step-failed": "Review",
  comment: "Open thread",
  storage: "Open Server storage",
};

const KIND_ICONS: Record<
  NotificationKind,
  { glyph: LucideIcon; className: string }
> = {
  "reply-finished": { glyph: CircleCheck, className: "text-success" },
  "needs-you": { glyph: Shield, className: "text-warning" },
  "step-failed": { glyph: CircleX, className: "text-destructive" },
  comment: { glyph: MessageSquare, className: "text-info" },
  storage: { glyph: Database, className: "text-warning" },
};

export type BannerPlace = { y: number; scale: number; layer: number };

type NotificationBannerProps = {
  notification: Notification;
  running: boolean;
  behind: boolean;
  place: BannerPlace;
  onOpen: () => void;
  onDismiss: () => void;
};

function keepFocus(event: React.MouseEvent): void {
  event.preventDefault();
}

export function NotificationBanner({
  notification,
  running,
  behind,
  place,
  onOpen,
  onDismiss,
}: NotificationBannerProps) {
  useCountdown({ running, durationMs: BANNER_DURATION_MS, onEnd: onDismiss });
  const icon = KIND_ICONS[notification.kind];
  const Glyph = icon.glyph;
  const closeOnEscape = (event: React.KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    event.preventDefault();
    onDismiss();
  };
  return (
    <div
      role="group"
      aria-label={notification.title}
      aria-hidden={behind ? true : undefined}
      inert={behind}
      data-slot="notification-banner"
      className="pointer-events-auto absolute inset-x-0 top-0 z-(--banner-layer) h-15 origin-bottom translate-y-(--banner-y) scale-(--banner-scale) transition duration-200 ease-out"
      style={{
        "--banner-y": `${place.y}px`,
        "--banner-scale": place.scale,
        "--banner-layer": place.layer,
      }}
    >
      <Card size="list" lift="raised" className="relative h-full">
        <div
          className={cn(
            "flex h-full items-center gap-3 px-3 transition-opacity duration-200",
            behind && "opacity-0",
          )}
        >
          <Glyph
            aria-hidden="true"
            className={cn("size-4 shrink-0", icon.className)}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-item-title font-semibold">
              {notification.title}
            </div>
            <div className="truncate text-item-detail-muted">
              {notification.subtitle}
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 after:absolute after:inset-0"
            onMouseDown={keepFocus}
            onKeyDown={closeOnEscape}
            onClick={onOpen}
          >
            {ACTION_LABELS[notification.kind]}
          </Button>
        </div>
        <span
          aria-hidden="true"
          data-paused={running ? undefined : ""}
          className="countdown absolute inset-x-3 bottom-0 h-0.5 origin-left rounded-full bg-muted-foreground/25"
          style={{ "--countdown-duration": `${BANNER_DURATION_MS}ms` }}
        />
      </Card>
      <Button
        variant="banner-dismiss"
        size="dot"
        aria-label="Dismiss"
        className="absolute -top-2 -left-2 z-10"
        onMouseDown={keepFocus}
        onKeyDown={closeOnEscape}
        onClick={onDismiss}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}
