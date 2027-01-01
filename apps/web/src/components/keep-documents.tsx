import { CloudOff, Pin } from "lucide-react";

import { Button } from "~/components/ui/button";
import type { DocumentsKeeping } from "~/hooks/use-keep-documents";
import { THIS_DEVICE } from "~/lib/secret-place";

type KeepDocumentsProps = { keeping: DocumentsKeeping | null };

export function KeepDocuments({ keeping }: KeepDocumentsProps) {
  if (keeping === null) {
    return null;
  }
  const { change, unreachable, onChange } = keeping;
  return (
    <div className="flex flex-col items-start gap-2">
      {unreachable !== null && (
        <p role="status" className="flex items-start gap-1.5 text-row-muted">
          <CloudOff aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>{unreachable}</span>
        </p>
      )}
      {change !== null && (
        <Button variant="outline" size="sm" onClick={onChange}>
          <Pin aria-hidden="true" />
          {change === "stop"
            ? "Stop always keeping"
            : `Always keep on ${THIS_DEVICE.device}`}
        </Button>
      )}
    </div>
  );
}
