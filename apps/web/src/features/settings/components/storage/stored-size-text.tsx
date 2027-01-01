import type { SizeShown } from "~/features/settings/lib/storage-view";
import { formatStoredBytes } from "~/lib/format";

export function StoredSizeText({ size }: { size: SizeShown }) {
  if (size === "waiting") {
    return (
      <span className="text-muted-foreground">
        <span aria-hidden="true">–</span>
        <span className="sr-only">Not measured yet</span>
      </span>
    );
  }
  return size === "unread" ? (
    <span className="whitespace-nowrap text-muted-foreground">Not known</span>
  ) : (
    <span className="tabular-nums">{formatStoredBytes(size)}</span>
  );
}
