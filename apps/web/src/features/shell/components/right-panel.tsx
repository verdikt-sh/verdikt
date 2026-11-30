import {
  PanelSlot,
  PanelSlotProvider,
} from "~/components/app-shell/panel-slot";
import { PanelButton } from "~/features/shell/components/panel-button";
import { cn } from "~/lib/cn";

type RightPanelProps = {
  reading: boolean;
  fullPage: boolean;
  folded: boolean;
  onHide: () => void;
  children: React.ReactNode;
};

export function RightPanel({
  reading,
  fullPage,
  folded,
  onHide,
  children,
}: RightPanelProps) {
  return (
    <PanelSlotProvider>
      <aside
        aria-label="Task panel"
        data-full-page={fullPage ? "" : undefined}
        inert={folded && !fullPage}
        className={cn(
          "flex min-w-0 flex-col overflow-hidden bg-background",
          fullPage
            ? "absolute inset-y-0 right-0 left-(--sidebar-width) z-25"
            : "h-full border-l",
        )}
      >
        <div
          className={cn(
            "app-drag flex h-11 shrink-0 items-center justify-end border-b pr-2",
            reading ? "gap-1" : "gap-1.5",
            !fullPage && (reading ? "pl-1.5" : "pl-3"),
            fullPage &&
              (reading ? "pl-beside-lights-1.5" : "pl-beside-lights-3"),
          )}
        >
          <PanelSlot />
          <PanelButton side="right" action="hide" onClick={onHide} />
        </div>
        <div className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col">
          {children}
        </div>
      </aside>
    </PanelSlotProvider>
  );
}
