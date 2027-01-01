import type { Automation, TaskList } from "@repo/sdk";
import type { Notification, NotificationTarget } from "@repo/sdk/notification";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";

import { useAutomations } from "~/api/automation.queries";
import { NotificationStack } from "~/features/notifications/components/notification-stack";
import {
  useNotificationBannerActions,
  useNotificationBanners,
} from "~/features/notifications/hooks/use-notification-banners";
import { playChime } from "~/features/notifications/lib/chime";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useOpenNotificationTarget } from "~/hooks/use-open-notification-target";
import { useWindowFocused } from "~/hooks/use-window-focused";
import { onNotification } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";
import { everyTask } from "~/lib/task-cache";

type ViewedPlace = {
  pathname: string;
  doc: string | null;
  tab: string | null;
  conversation: string | null;
  orgId: string | null;
};

function taskPaths(taskId: string): readonly string[] {
  return [`/tasks/${taskId}`, `/board/tasks/${taskId}`];
}

function under(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

function textIn(search: unknown, name: string): string | null {
  const value: unknown =
    typeof search === "object" && search !== null
      ? Reflect.get(search, name)
      : undefined;
  return typeof value === "string" ? value : null;
}

function placeOf(location: {
  pathname: string;
  search: unknown;
}): Omit<ViewedPlace, "orgId"> {
  return {
    pathname: location.pathname,
    doc: textIn(location.search, "doc"),
    tab: textIn(location.search, "tab"),
    conversation: textIn(location.search, "conversation"),
  };
}

function targetShown(target: NotificationTarget, place: ViewedPlace): boolean {
  if (target.kind === "session") {
    return (
      place.conversation === target.taskId ||
      place.pathname === `/tasks/${target.taskId}/sessions/${target.sessionId}`
    );
  }
  if (target.kind === "step") {
    return (
      place.pathname ===
      `/tasks/${target.taskId}/runs/${target.runId}/steps/${String(target.seq)}`
    );
  }
  if (target.kind === "storage") {
    return (
      place.orgId === target.orgId &&
      (place.pathname === "/settings/server-storage" ||
        (place.pathname === "/insights" && place.tab === "storage"))
    );
  }
  if (target.kind === "task") {
    return place.pathname === `/tasks/${target.taskId}`;
  }
  if (target.kind === "agents") {
    return under(place.pathname, "/settings/agents");
  }
  if (target.kind === "unsent") {
    return (
      place.pathname === "/settings/organization/not-sent" &&
      place.orgId === target.orgId
    );
  }
  if (target.kind === "organisation") {
    return (
      place.pathname === "/settings/organization" &&
      place.orgId === target.orgId
    );
  }
  if (target.kind === "automation") {
    return place.pathname === `/automations/${target.automationId}`;
  }
  if (target.kind === "held-run") {
    return (
      place.pathname ===
      `/automations/${target.automationId}/runs/${target.occurrenceId}`
    );
  }
  return (
    place.doc === target.path &&
    taskPaths(target.taskId).some((base) => under(place.pathname, base))
  );
}

function problemGone(
  target: Extract<NotificationTarget, { kind: "automation" | "held-run" }>,
  automations: readonly Automation[] | null,
): boolean {
  const automation = automations?.find(({ id }) => id === target.automationId);
  if (automation === undefined) return false;
  if (target.kind === "automation") {
    return automation.pause === null || !automation.enabled;
  }
  const { runs, lastRun } = automation;
  const run = [...runs, ...(lastRun === null ? [] : [lastRun])].find(
    ({ id }) => id === target.occurrenceId,
  );
  return (
    run !== undefined && run.status !== "held" && run.status !== "starting"
  );
}

function targetGone(
  { kind, target }: Pick<Notification, "kind" | "target">,
  {
    list,
    automations,
  }: {
    list: TaskList | undefined;
    automations: readonly Automation[] | null;
  },
): boolean {
  if (target.kind === "automation" || target.kind === "held-run") {
    return kind === "needs-you" && problemGone(target, automations);
  }
  if (list === undefined || !("taskId" in target)) return false;
  if (target.kind === "thread" && target.memberTask) return false;
  const task = everyTask(list).find(({ id }) => id === target.taskId);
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
  const tab = useRouterState({ select: (s) => placeOf(s.location).tab });
  const conversation = useRouterState({
    select: (s) => placeOf(s.location).conversation,
  });
  const orgId = useShownSpace().current;
  const { automations } = useAutomations(orgId);
  const { data: taskList } = useQuery({ ...taskListQuery(), enabled: false });

  const receive = useEffectEvent((notification: Notification) => {
    if (
      targetShown(notification.target, {
        ...placeOf(router.state.location),
        orgId,
      })
    ) {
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
      ({ kind, target }) =>
        targetShown(target, { pathname, doc, tab, conversation, orgId }) ||
        targetGone({ kind, target }, { list: taskList, automations }),
    );
  }, [
    dismissWhere,
    pathname,
    doc,
    tab,
    conversation,
    orgId,
    taskList,
    automations,
  ]);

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
