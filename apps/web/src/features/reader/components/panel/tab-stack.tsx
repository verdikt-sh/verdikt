import { Activity, useEffect, useSyncExternalStore } from "react";

import type { DocumentListing } from "~/features/reader/components/header/reader-header";
import type { TabReader } from "~/features/reader/components/panel/tab-reader";
import type { DocumentDeletion } from "~/features/reader/hooks/use-document-deletion";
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
  listings: ReadonlyMap<string, DocumentListing> | null;
  onAddDocument?: (path: string) => void;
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
  listings,
  onAddDocument,
  deletion,
  focusOnShow,
  links,
  actions,
}: TabStackProps) {
  const { taskId, tabs, doc } = state;
  const Reader = useTabReader();
  if (Reader === null) return null;
  return (
    <>
      {tabs.map((path) => {
        const shown = path === doc;
        return (
          <Activity key={path} mode={shown ? "visible" : "hidden"}>
            <Reader
              taskId={taskId}
              path={path}
              source={source}
              listing={
                listings === null ? null : (listings.get(path) ?? "worktree")
              }
              onAddDocument={onAddDocument}
              onDelete={
                deletion?.deletable(path) === true
                  ? (opener: HTMLElement | null) => {
                      deletion.ask(path, opener);
                    }
                  : undefined
              }
              shown={shown}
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
