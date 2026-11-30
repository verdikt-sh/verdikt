import { CopyAllButton } from "~/features/comments/components/menu/copy-all-button";

type ColumnHeaderProps = {
  count: number;
  onCopyAll: () => void;
};

export function ColumnHeader({ count, onCopyAll }: ColumnHeaderProps) {
  return (
    <div className="sticky top-0 z-10 flex h-10 shrink-0 items-center gap-1.5 bg-background pr-3 pl-1">
      <span className="text-note-muted font-medium">Comments</span>
      <span className="text-note-muted tabular-nums">{count}</span>
      {count > 0 ? <CopyAllButton onCopyAll={onCopyAll} /> : null}
    </div>
  );
}
