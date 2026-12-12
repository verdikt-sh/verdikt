import type { ReactNode } from "react";

import { Card } from "~/components/ui/card";

type StatTileProps = {
  label: string;
  value: string;
  detail?: string | undefined;
  children?: ReactNode;
};

export function StatTile({ label, value, detail, children }: StatTileProps) {
  return (
    <Card size="tile" role="group" aria-label={label}>
      <div className="text-item-detail-muted">{label}</div>
      <div className="text-welcome-title tabular-nums">{value}</div>
      {detail !== undefined && (
        <div className="text-item-detail-muted">{detail}</div>
      )}
      {children}
    </Card>
  );
}
