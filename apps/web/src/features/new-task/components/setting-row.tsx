import type { ReactNode } from "react";

export function SettingRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex h-11 items-center justify-between gap-3">
      <span title={label} className="min-w-0 truncate text-note-muted">
        {label}
      </span>
      {children}
    </div>
  );
}
