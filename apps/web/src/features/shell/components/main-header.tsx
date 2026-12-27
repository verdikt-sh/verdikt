import { HeaderSlot } from "~/components/app-shell/header-slot";
import { HistoryButtons } from "~/components/app-shell/history-buttons";
import { PanelButton } from "~/features/shell/components/panel-button";
import type { PanelSide } from "~/features/shell/lib/panel-layout";

type MainHeaderProps = {
  title?: string | undefined;
  folded: Record<PanelSide, boolean>;
  onShow: (side: PanelSide) => void;
};

export function MainHeader({ title, folded, onShow }: MainHeaderProps) {
  return (
    <header
      data-sidebar-folded={folded.sidebar}
      className="@container/header app-drag flex h-11 shrink-0 items-center gap-2 border-b pr-2 pl-beside-lights-3"
    >
      {folded.sidebar && (
        <div className="flex shrink-0 items-center gap-1">
          <HistoryButtons />
          <PanelButton
            side="sidebar"
            action="show"
            onClick={() => {
              onShow("sidebar");
            }}
          />
        </div>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-2 [&_a]:app-no-drag [&_button]:app-no-drag">
        {title !== undefined && (
          <span className="truncate text-item-title">{title}</span>
        )}
        <HeaderSlot name="title" />
      </div>
      <div className="app-no-drag flex shrink-0 items-center gap-1">
        <HeaderSlot name="actions" />
      </div>
      {folded.right && (
        <PanelButton
          side="right"
          action="show"
          onClick={() => {
            onShow("right");
          }}
        />
      )}
    </header>
  );
}
