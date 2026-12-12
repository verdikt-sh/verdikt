import type { ReactNode } from "react";

import { Empty } from "~/components/ui/empty";
import { Stage } from "~/components/ui/stage";

type InsightsNoticeProps = {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
  children: ReactNode;
};

export function InsightsNotice({
  icon,
  title,
  action,
  children,
}: InsightsNoticeProps) {
  return (
    <Stage>
      <div className="flex flex-col items-center gap-4 px-8">
        <Empty frame="none" icon={icon} title={title}>
          {children}
        </Empty>
        {action}
      </div>
    </Stage>
  );
}
