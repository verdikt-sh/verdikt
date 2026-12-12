import { Activity, useEffect, useSyncExternalStore } from "react";

import type { TabReader } from "~/features/reader/components/panel/tab-reader";
import type { DocumentDeletion } from "~/features/reader/hooks/use-document-deletion";
import { useLiveFrames } from "~/features/reader/hooks/use-live-frames";
import type { PanelActions } from "~/features/reader/hooks/use-panel-actions";
import {
  shownPlace,
  type PanelState,
} from "~/features/reader/hooks/use-panel-state";
import { warmReaderEngine } from "~/features/reader/lib/engine/reader-engine";
import type {
  ReaderLinks,
  ReaderSource,
} from "~/features/reader/lib/reader-document";
import { loadedCode } from "~/lib/loaded-code";
import { recalledTab } from "~/lib/task-panels";

type TabStackProps = {
  state: PanelState & { taskId: string };
  source: ReaderSource;
  deletion?: DocumentDeletion | undefined;
  focusOnShow: string | null;
  links: ReaderLinks;
  actions: PanelActions;
};

const TAB_READER = loadedCode(
  () => import("~/features/reader/components/panel/tab-reader"),
  "reader",
);

export function warmTabReader(): void {
  void TAB_READER.load();
  warmReaderEngine();
}

function useTabReader(): typeof TabReader | null {
  const module = useSyncExternalStore(TAB_READER.subscribe, TAB_READER.loaded);
  useEffect(() => {
    if (module === null) warmTabReader();
  }, [module]);
  return module?.TabReader ?? null;
}

export function TabStack({
  state,
  source,
  deletion,
  focusOnShow,
  links,
  actions,
}: TabStackProps) {
  const { taskId, tabs, doc } = state;
  const Reader = useTabReader();
  const live = useLiveFrames({ tabs, doc });
  if (Reader === null) return null;
  return (
    <>
      {tabs.toSorted().map((path) => {
        const shown = path === doc;
        return (
          <Activity key={path} mode={shown ? "visible" : "hidden"}>
            <Reader
              taskId={taskId}
              path={path}
              source={source}
              onDelete={
                deletion?.deletable(path) === true
                  ? (opener: HTMLElement | null) => {
                      deletion.ask(path, opener);
                    }
                  : undefined
              }
              shown={shown}
              live={live.includes(path)}
              focusOnShow={path === focusOnShow}
              place={shownPlace(
                shown ? state.place : recalledTab({ taskId, path }),
              )}
              links={links}
              actions={actions}
            />
          </Activity>
        );
      })}
    </>
  );
}
