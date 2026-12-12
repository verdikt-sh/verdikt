import type { OpenInItem } from "@repo/sdk";

import { useOpenTask } from "~/api/open-in.mutations";
import { useOpenIn, useReadOpenIn } from "~/api/open-in.queries";
import { notifyFailure } from "~/lib/notify";
import { describeMenu, type OpenInMenu, shownItems } from "~/lib/open-in-menu";

export type OpenInTask = {
  items: readonly OpenInItem[];
  menu: OpenInMenu;
  open: (item: OpenInItem) => void;
};

export type OpenInDefault = "editor" | "finder";

function useOpenTaskIn(): (taskId: string, item: OpenInItem) => void {
  const openTask = useOpenTask();
  return (taskId, item) => {
    openTask.mutate(
      { taskId, itemId: item.id },
      {
        onError: (error) => {
          notifyFailure(error, {
            code: "UNEXPECTED",
            values: { name: item.name },
          });
        },
      },
    );
  };
}

export function useOpenInTask(taskId: string | null): OpenInTask {
  const openIn = useOpenIn();
  const openTaskIn = useOpenTaskIn();
  const listed = openIn.data?.items ?? [];
  return {
    items: shownItems(listed),
    menu: describeMenu(listed),
    open: (item) => {
      if (taskId !== null) {
        openTaskIn(taskId, item);
      }
    },
  };
}

function defaultItem(
  items: readonly OpenInItem[],
  target: OpenInDefault,
): OpenInItem | undefined {
  const menu = describeMenu(items);
  const id =
    target === "editor" ? menu.editorShortcutId : menu.finderShortcutId;
  return items.find((item) => item.id === id);
}

export function useOpenInDefault(): (
  taskId: string | null,
  target: OpenInDefault,
) => Promise<void> {
  const readOpenIn = useReadOpenIn();
  const open = useOpenTaskIn();
  return async (taskId, target) => {
    if (taskId === null) {
      return;
    }
    const list = await readOpenIn().catch(() => null);
    if (list === null) {
      notifyFailure(null, "UNEXPECTED");
      return;
    }
    const item = defaultItem(list.items, target);
    if (item !== undefined) {
      open(taskId, item);
    }
  };
}
