import type { ReactNode } from "react";

export function FieldRow({
  label,
  labelId,
  children,
}: {
  label: string;
  labelId: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-4">
      <span id={labelId} className="text-note-muted">
        {label}
      </span>
      <div className="@container flex min-w-0 flex-wrap items-center gap-2">
        {children}
      </div>
    </div>
  );
}
