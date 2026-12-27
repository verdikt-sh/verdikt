import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle } from "~/components/app-shell/page";

export function InsightsTitle({ scope }: { scope: string }) {
  return (
    <HeaderPortal slot="title">
      <HeaderTitle tone="current">Insights</HeaderTitle>
      <span className="min-w-0 truncate text-item-detail-muted">
        <span aria-hidden="true">· </span>
        {scope}
      </span>
    </HeaderPortal>
  );
}
