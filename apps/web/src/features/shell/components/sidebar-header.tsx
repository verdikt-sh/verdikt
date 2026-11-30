import { PanelButton } from "~/features/shell/components/panel-button";

type SidebarHeaderProps = {
  onHide: () => void;
};

export function SidebarHeader({ onHide }: SidebarHeaderProps) {
  return (
    <div className="app-drag flex h-11 shrink-0 items-center justify-end pr-2 pl-(--window-controls-inset)">
      <PanelButton side="sidebar" action="hide" onClick={onHide} />
    </div>
  );
}
