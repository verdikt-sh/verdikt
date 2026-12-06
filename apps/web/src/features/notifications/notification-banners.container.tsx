import type { TaskList } from "@repo/sdk";
import type { Notification, NotificationTarget } from "@repo/sdk/notification";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";

import { NotificationStack } from "~/features/notifications/components/notification-stack";
import {
  useNotificationBannerActions,
  useNotificationBanners,
} from "~/features/notifications/hooks/use-notification-banners";
import { playChime } from "~/features/notifications/lib/chime";
import { useOpenNotificationTarget } from "~/hooks/use-open-notification-target";
import { useWindowFocused } from "~/hooks/use-window-focused";
import { onNotification } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";

type ViewedPlace = { pathname: string; doc: string | null };

function taskPaths(taskId: string): readonly string[] {
  return [`/tasks/${taskId}`, `/board/tasks/${taskId}`];
}

function under(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

function placeOf(location: { pathname: string; search: unknown }): ViewedPlace {
  const doc: unknown =
    typeof location.search === "object" && location.search !== null
      ? Reflect.get(location.search, "doc")
      : undefined;
  return {
    pathname: location.pathname,
    doc: typeof doc === "string" ? doc : null,
  };
}

function targetShown(target: NotificationTarget, place: ViewedPlace): boolean {
  if (target.kind === "session") {
    return (
      place.pathname === `/tasks/${target.taskId}/sessions/${target.sessionId}`
    );
  }
  return (
    place.doc === target.path &&
    taskPaths(target.taskId).some((base) => under(place.pathname, base))
  );
}

function targetGone(
  target: NotificationTarget,
  list: TaskList | undefined,
): boolean {
  if (list === undefined) return false;
  if (target.kind === "thread" && target.memberTask) return false;
  const task = list.tasks.find(({ id }) => id === target.taskId);
  if (task === undefined) return true;
  return (
    target.kind === "session" &&
    !task.sessions.some(({ id }) => id === target.sessionId)
  );
}

export function NotificationBannersContainer() {
  const router = useRouter();
  const banners = useNotificationBanners();
  const { show, dismiss, dismissWhere } = useNotificationBannerActions();
  const openTarget = useOpenNotificationTarget();
  const focused = useWindowFocused();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const doc = useRouterState({ select: (s) => placeOf(s.location).doc });
  const { data: taskList } = useQuery({ ...taskListQuery(), enabled: false });

  const receive = useEffectEvent((notification: Notification) => {
    if (targetShown(notification.target, placeOf(router.state.location))) {
      return;
    }
    if (show(notification) === "shown" && notification.sound) playChime();
  });

  useEffect(
    () =>
      onNotification((notification: Notification) => {
        receive(notification);
      }),
    [],
  );

  useEffect(() => {
    dismissWhere(
      ({ target }) =>
        targetShown(target, { pathname, doc }) || targetGone(target, taskList),
    );
  }, [dismissWhere, pathname, doc, taskList]);

  return (
    <NotificationStack
      banners={banners}
      focused={focused}
      onOpen={(notification) => {
        dismiss(notification.id);
        void openTarget(notification.target);
      }}
      onDismiss={dismiss}
    />
  );
}
