import "~/features/reader/components/markdown/anchors.css";
import "~/features/reader/components/source/source-comments.css";
import { Button } from "~/components/ui/button";

type LineLeadProps = {
  line: number;
  count: number;
  unread: boolean;
  open: boolean;
  onToggle: () => void;
};

function labelOf({
  line,
  count,
  unread,
}: {
  line: number;
  count: number;
  unread: boolean;
}): string {
  const label = `${count} ${count === 1 ? "comment" : "comments"} on line ${line}`;
  return unread ? `${label}, unread` : label;
}

export function LineLead({
  line,
  count,
  unread,
  open,
  onToggle,
}: LineLeadProps) {
  const variant = unread ? "unread" : "ghost-muted";
  return (
    <>
      <span
        data-line-lead=""
        aria-hidden="true"
        className="w-[22px] shrink-0"
      />
      {count > 0 ? (
        <span
          data-line-count=""
          data-find-skip=""
          className="absolute top-px left-2 select-none"
        >
          <Button
            variant={variant}
            size="xs"
            className="h-[18px] min-w-[18px]"
            data-unread={unread || undefined}
            aria-label={labelOf({ line, count, unread })}
            aria-expanded={open}
            onClick={onToggle}
          >
            {count}
          </Button>
        </span>
      ) : null}
    </>
  );
}
