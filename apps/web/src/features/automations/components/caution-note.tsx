import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

export function CautionNote({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-start gap-1.5 text-note-muted">
      <TriangleAlert
        aria-hidden="true"
        className="mt-px size-3.5 shrink-0 text-warning"
      />
      <span className="text-warning">{children}</span>
    </p>
  );
}
