import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Card } from "~/components/ui/card";

export function PaneNote({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
      <Card
        aria-hidden="true"
        size="list"
        tone="code"
        className="mb-2 size-9 items-center justify-center"
      >
        <Icon className="size-4 text-muted-foreground" />
      </Card>
      <p className="text-dialog-title">{title}</p>
      <p className="text-body-muted">{children}</p>
    </div>
  );
}
