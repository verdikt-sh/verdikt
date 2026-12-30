import { useNavigate, useParams, useSearch } from "@tanstack/react-router";

import { useKeepTaskPanels } from "~/api/task-panel.mutations";
import { BannerSlot } from "~/components/app-shell/banner-slot";
import { HeaderSlotProvider } from "~/components/app-shell/header-slot";
import { RightPanelShown } from "~/components/app-shell/panel-slot";
import { TabOpenedProvider } from "~/components/app-shell/tab-link";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "~/components/ui/resizable";
import { MainHeader } from "~/features/shell/components/main-header";
import { ReopenHandle } from "~/features/shell/components/reopen-handle";
import { RightPanel } from "~/features/shell/components/right-panel";
import { SidebarHeader } from "~/features/shell/components/sidebar-header";
import { usePanelLayout } from "~/features/shell/hooks/use-panel-layout";
import { PANEL_ACTIONS } from "~/features/shell/lib/panel-actions";
import {
  COLLAPSE_BELOW_MIN,
  isFolded,
  MAIN_MIN_WIDTH,
  PANEL_IDS,
  type PanelSide,
  rightPanelMode,
} from "~/features/shell/lib/panel-layout";
import { usePanel, usePanelsActions } from "~/features/shell/stores/panels";
import { useShortcut } from "~/hooks/use-shortcut";
import { useUserPlace } from "~/hooks/use-user-place";
import { useWindowControlsInset } from "~/hooks/use-window-controls-inset";
import { isFullPage, withFullPage } from "~/lib/panel-search";

type ShellContainerProps = {
  sidebar: React.ReactNode;
  children: React.ReactNode;
  title?: string | undefined;
  rightPanel: React.ReactNode;
  list: boolean;
  script?: boolean;
  elsewhere?: boolean;
};

const HIT_TARGET = { coarse: 20, fine: 8 };

const SEPARATOR_LABELS: Record<PanelSide, string> = {
  sidebar: "Resize sidebar",
  right: "Resize right panel",
};

export function ShellContainer({
  sidebar,
  children,
  title,
  rightPanel,
  list,
  script = false,
  elsewhere = false,
}: ShellContainerProps) {
  const actions = usePanelsActions();
  const windowControlsInset = useWindowControlsInset();
  useKeepTaskPanels();
  useUserPlace();
  const navigate = useNavigate();
  const rightFolded = usePanel("right").folded;
  const taskId = useParams({
    strict: false,
    select: (params) => params.taskId ?? null,
  });
  const panel = useSearch({
    strict: false,
    select: (search) => ({
      tabs: search.tabs?.length ?? 0,
      width: search.dw ?? null,
      fullPage: isFullPage({ taskId, search }),
    }),
  });
  const mode = rightPanelMode({
    taskId,
    tabs: panel.tabs,
    list,
    script,
    elsewhere,
  });
  const layout = usePanelLayout({
    mode,
    width: panel.width,
    fullPage: panel.fullPage,
  });
  const sidebarGone = isFolded(layout.sidebarWidth);
  const reading = mode === "reading" || mode === "script";
  const rightHidden = mode !== "none" && layout.folded.right;
  const { fullPage } = panel;

  const sidePanel = (
    side: PanelSide,
  ): React.ComponentProps<typeof ResizablePanel> => ({
    id: PANEL_IDS[side],
    collapsible: true,
    collapsedSize: 0,
    collapsedThreshold: COLLAPSE_BELOW_MIN,
    minSize: layout.bounds[side].min,
    maxSize: layout.bounds[side].max ?? "100%",
    defaultSize: layout.initialWidths[side],
    groupResizeBehavior: "preserve-pixel-size",
  });

  const separator = (
    side: PanelSide,
  ): React.ComponentProps<typeof ResizableHandle> => ({
    "aria-label": SEPARATOR_LABELS[side],
    disabled: layout.folded[side] || (side === "right" && mode === "none"),
    disableDoubleClick: true,
    onFocusCapture: () => {
      layout.grabbed(side);
    },
    onDoubleClick: () => {
      layout.reset(side);
    },
  });

  const show = (side: PanelSide): void => {
    actions.unfold(side);
  };

  const hideRight = (): void => {
    actions.fold("right");
    if (fullPage) {
      void navigate({
        to: ".",
        search: (previous) => withFullPage(previous, false),
        replace: true,
        resetScroll: false,
      });
    }
  };

  const toggle = (side: PanelSide): void => {
    if (side === "right" && fullPage) {
      hideRight();
    } else if (layout.folded[side]) {
      actions.unfold(side);
    } else {
      actions.fold(side);
    }
  };

  useShortcut(PANEL_ACTIONS.sidebar.shortcut, () => {
    toggle("sidebar");
  });
  useShortcut(PANEL_ACTIONS.right.shortcut, () => {
    if (mode !== "none") {
      toggle("right");
    }
  });

  useShortcut("open-file", () => {
    if (mode !== "none") show("right");
  });

  const unfoldToRead = (): void => {
    if (rightFolded) {
      actions.unfold("right");
    }
  };

  return (
    <TabOpenedProvider onOpened={unfoldToRead}>
      <div
        className="relative flex h-dvh min-h-0 overflow-hidden"
        style={{
          "--sidebar-width": `${layout.sidebarWidth}px`,
          "--window-controls-inset": windowControlsInset,
        }}
      >
        <ResizablePanelGroup
          orientation="horizontal"
          groupRef={layout.groupRef}
          elementRef={layout.groupElementRef}
          resizeTargetMinimumSize={HIT_TARGET}
          onLayoutChange={layout.onLayoutChange}
          onLayoutChanged={layout.onLayoutChanged}
          className="min-w-0 flex-1"
        >
          <ResizablePanel
            {...sidePanel("sidebar")}
            disabled={layout.fullPageDrag.sidebarHeld}
          >
            <aside
              aria-label="Sidebar"
              className="flex h-full min-w-0 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar text-sidebar-foreground"
            >
              <SidebarHeader
                folded={sidebarGone}
                onHide={() => {
                  actions.fold("sidebar");
                }}
              />
              {sidebar}
            </aside>
          </ResizablePanel>
          <ResizableHandle {...separator("sidebar")} />
          <ResizablePanel
            id={PANEL_IDS.main}
            minSize={MAIN_MIN_WIDTH}
            inert={fullPage}
            className="isolate"
          >
            <HeaderSlotProvider>
              <div className="flex h-full min-w-0 flex-col">
                <MainHeader
                  title={title}
                  folded={{
                    sidebar: sidebarGone,
                    right: rightHidden,
                  }}
                  onShow={show}
                />
                <BannerSlot />
                <div className="flex min-h-0 flex-1 flex-col">
                  <RightPanelShown value={!rightHidden}>
                    {children}
                  </RightPanelShown>
                </div>
              </div>
            </HeaderSlotProvider>
          </ResizablePanel>
          <ResizableHandle
            {...separator("right")}
            onPointerMove={layout.fullPageDrag.onPointerMove}
            onLostPointerCapture={layout.fullPageDrag.onLostPointerCapture}
          />
          <ResizablePanel {...sidePanel("right")}>
            {mode !== "none" && (
              <RightPanel
                reading={reading}
                fullPage={fullPage}
                sidebarFolded={sidebarGone}
                folded={layout.folded.right}
                onHide={hideRight}
              >
                {rightPanel}
              </RightPanel>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
        {layout.folded.sidebar && (
          <ReopenHandle
            side="sidebar"
            onOpen={() => {
              show("sidebar");
            }}
          />
        )}
        {rightHidden && (
          <ReopenHandle
            side="right"
            onOpen={() => {
              show("right");
            }}
          />
        )}
      </div>
    </TabOpenedProvider>
  );
}
