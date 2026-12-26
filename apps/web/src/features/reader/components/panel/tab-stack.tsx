import { isVariantDir } from "@repo/sdk/variant-path";
import { Activity, useEffect, useSyncExternalStore } from "react";

import type {
  TabReader,
  TabReaderActions,
} from "~/features/reader/components/panel/tab-reader";
import { VariantChangesReader } from "~/features/reader/components/variant/variant-changes-reader";
import type { DocumentDeletion } from "~/features/reader/hooks/use-document-deletion";
import { useLiveFrames } from "~/features/reader/hooks/use-live-frames";
import {
  shownPlace,
  type PanelState,
} from "~/features/reader/hooks/use-panel-state";
import { warmReaderEngine } from "~/features/reader/lib/engine/reader-engine";
import type {
  ReaderLinks,
  ReaderSource,
} from "~/features/reader/lib/reader-document";
import { versionAt, type VersionedDocument } from "~/lib/document-versions";
import { loadedCode } from "~/lib/loaded-code";
import { recalledTab } from "~/lib/task-panels";

type TabStackProps = {
  state: PanelState & { taskId: string };
  source: ReaderSource;
  documents: readonly VersionedDocument[];
  deletion?: DocumentDeletion | undefined;
  focusOnShow: string | null;
  links: ReaderLinks;
  actions: TabReaderActions;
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
  documents,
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
            {isVariantDir(path) ? (
              <VariantChangesReader
                taskId={taskId}
                path={path}
                onSwap={actions.swap}
              />
            ) : (
              <Reader
                taskId={taskId}
                path={path}
                source={source}
                document={versionAt(documents, path)?.document ?? null}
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
            )}
          </Activity>
        );
      })}
    </>
  );
}
