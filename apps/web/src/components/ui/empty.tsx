import * as React from "react";

import { cn } from "~/lib/cn";

type EmptyProps = {
  icon: React.ReactNode;
  title: string;
  frame?: "dashed" | "none";
  action?: React.ReactNode;
  children: React.ReactNode;
};

function EmptyIcon({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      data-slot="empty-icon"
      className={cn(
        "flex size-9 items-center justify-center rounded-lg border bg-muted/50 text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

function Empty({
  icon,
  title,
  frame = "dashed",
  action,
  children,
}: EmptyProps) {
  return (
    <div
      data-slot="empty"
      className={
        frame === "dashed"
          ? "flex flex-col items-center rounded-lg border border-dashed p-8 text-center"
          : "flex flex-col items-center text-center"
      }
    >
      <EmptyIcon>{icon}</EmptyIcon>
      <div className="mt-4 text-dialog-title leading-compact">{title}</div>
      <p className="mt-1.5 max-w-105 text-body-muted">{children}</p>
      {action !== undefined && <div className="mt-4">{action}</div>}
    </div>
  );
}

export { Empty, EmptyIcon };
