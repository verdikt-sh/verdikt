import { File } from "lucide-react";

import { Button } from "~/components/ui/button";
import { revealLabel, useOpenFileWith } from "~/hooks/use-open-path";
import { formatBytes } from "~/lib/format";

type FileCardProps = {
  taskId: string;
  path: string;
  name: string;
  size: number | null;
  opens: boolean;
};

export function FileCard({ taskId, path, name, size, opens }: FileCardProps) {
  const open = useOpenFileWith(taskId);
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
      <File aria-hidden="true" className="size-6 text-document-file" />
      <p className="text-item-title">{name}</p>
      {size !== null && <p className="text-row-muted">{formatBytes(size)}</p>}
      {opens && (
        <div className="mt-1 flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              open(path, "default-app");
            }}
          >
            Open
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              open(path, "file-manager");
            }}
          >
            {revealLabel()}
          </Button>
        </div>
      )}
    </div>
  );
}
