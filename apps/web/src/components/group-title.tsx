import { formatCount } from "~/lib/count";

export function GroupTitle({
  title,
  count,
}: {
  title: string;
  count: number | null;
}) {
  return (
    <div role="presentation" className="flex items-center px-1 pt-4 pb-1">
      <span className="text-menu-label-muted">{title}</span>
      {count !== null && (
        <span className="ml-1.5 text-chip text-muted-foreground/70 tabular-nums">
          {formatCount(count)}
        </span>
      )}
    </div>
  );
}
