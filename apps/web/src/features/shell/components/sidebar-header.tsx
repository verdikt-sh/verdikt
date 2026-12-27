import { HistoryButtons } from "~/components/app-shell/history-buttons";
import { PanelButton } from "~/features/shell/components/panel-button";

type SidebarHeaderProps = {
  folded: boolean;
  onHide: () => void;
};

export function SidebarHeader({ folded, onHide }: SidebarHeaderProps) {
  return (
    <div className="app-drag flex h-11 shrink-0 items-center pr-2 pl-window-controls-3">
      {!folded && <HistoryButtons />}
      <div className="ml-auto flex">
        <PanelButton side="sidebar" action="hide" onClick={onHide} />
      </div>
    </div>
  );
}
