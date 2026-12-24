import type { Notification } from "@repo/sdk/notification";
import { useState } from "react";

import {
  type BannerPlace,
  NotificationBanner,
} from "~/features/notifications/components/notification-banner";
import { useHovered } from "~/features/notifications/hooks/use-hovered";
import { useClearPlace } from "~/hooks/use-clear-place";

const BANNER_HEIGHT_PX = 60;

const EXPANDED_GAP_PX = 8;

const PEEK_PX = 6;

const EDGE_PX = 12;

const SHRINK_PER_CARD = 0.05;

type NotificationStackProps = {
  banners: readonly Notification[];
  focused: boolean;
  onOpen: (notification: Notification) => void;
  onDismiss: (id: string) => void;
};

function placed({
  index,
  expanded,
}: {
  index: number;
  expanded: boolean;
}): BannerPlace {
  return expanded
    ? {
        y: index * (BANNER_HEIGHT_PX + EXPANDED_GAP_PX),
        scale: 1,
        layer: -index,
      }
    : { y: index * PEEK_PX, scale: 1 - index * SHRINK_PER_CARD, layer: -index };
}

function stackHeight({
  count,
  expanded,
}: {
  count: number;
  expanded: boolean;
}): number {
  return expanded
    ? count * BANNER_HEIGHT_PX + (count - 1) * EXPANDED_GAP_PX
    : BANNER_HEIGHT_PX + (count - 1) * PEEK_PX;
}

export function NotificationStack({
  banners,
  focused,
  onOpen,
  onDismiss,
}: NotificationStackProps) {
  const [stack, setStack] = useState<HTMLElement | null>(null);
  const hovered = useHovered(stack);
  const expanded = hovered && banners.length > 1;
  const running = focused && !hovered;
  const read = () =>
    stack === null
      ? null
      : {
          element: stack,
          sizes: {
            unfolded: {
              width: stack.offsetWidth,
              height: stackHeight({ count: banners.length, expanded: true }),
            },
            folded: {
              width: stack.offsetWidth,
              height: stackHeight({ count: banners.length, expanded: false }),
            },
          },
          held: hovered,
        };
  const { x, y } = useClearPlace({
    shown: stack !== null,
    corner: "top-right",
    edge: EDGE_PX,
    read,
  });
  if (banners.length === 0) return null;
  return (
    <section
      ref={setStack}
      aria-label="Notifications"
      aria-live="polite"
      className="group/stack fixed top-[calc(--spacing(13)+var(--clear-y))] right-[calc(--spacing(3)+var(--clear-x))] isolate z-40 h-(--stack-height) w-89 max-w-[calc(100vw-1.5rem)]"
      style={{
        "--stack-height": `${stackHeight({ count: banners.length, expanded })}px`,
        "--clear-x": `${x}px`,
        "--clear-y": `${y}px`,
      }}
    >
      {banners.map((notification, index) => (
        <NotificationBanner
          key={notification.id}
          notification={notification}
          running={running}
          behind={!expanded && index > 0}
          place={placed({ index, expanded })}
          onOpen={() => {
            onOpen(notification);
          }}
          onDismiss={() => {
            onDismiss(notification.id);
          }}
        />
      ))}
    </section>
  );
}
