import type { ShortcutFired, ShortcutId } from "@repo/sdk/electron-bridge";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";

import { useAnyAgentLaunchBlock } from "~/api/agent.queries";
import { useReadTaskList } from "~/api/task-list.queries";
import { useOpenInDefault } from "~/hooks/use-open-in-task";
import { useOwnTaskId } from "~/hooks/use-task-on-screen";
import { knownRunTaskIds } from "~/lib/automation-runs";
import { onShortcut } from "~/lib/host";
import { settingsSectionAt } from "~/lib/settings-section";
import { tasksInSidebarOrder } from "~/lib/sidebar-sections";
import { taskLanding } from "~/lib/task-landing";

type PageShortcutsProps = {
  takeEarly: () => readonly ShortcutFired[];
};

export function PageShortcuts({ takeEarly }: PageShortcutsProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const readTaskList = useReadTaskList();
  const agentLaunchBlock = useAnyAgentLaunchBlock();
  const taskId = useOwnTaskId();
  const openDefault = useOpenInDefault();

  const handlers: Partial<Record<ShortcutId, (index: number) => void>> = {
    "new-task": () => {
      if (agentLaunchBlock === null) {
        void router.navigate({ to: "/new-task" });
      }
    },
    settings: () => {
      if (settingsSectionAt(router.state.location.pathname) === null) {
        void router.navigate({ to: "/settings" });
      }
    },
    "open-in-editor": () => void openDefault(taskId, "editor"),
    "open-in-finder": () => void openDefault(taskId, "finder"),
    "go-to-task": (index) => {
      void readTaskList()
        .catch(() => null)
        .then((list) => {
          const task = tasksInSidebarOrder(
            list?.tasks ?? [],
            knownRunTaskIds(queryClient),
          )[index];
          if (task === undefined) {
            return;
          }
          const landing = taskLanding(task.id, task.sessions);
          const { pathname } = router.buildLocation(landing);
          if (router.latestLocation.pathname !== pathname) {
            void router.navigate(landing);
          }
        });
    },
    back: () => router.history.back(),
    forward: () => router.history.forward(),
  };

  const handle = useEffectEvent((fired: ShortcutFired) => {
    handlers[fired.id]?.(fired.index);
  });

  useEffect(() => {
    for (const fired of takeEarly()) {
      handle(fired);
    }
    return onShortcut(handle);
  }, [takeEarly]);

  return null;
}
