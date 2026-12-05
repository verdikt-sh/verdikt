import { Badge } from "~/components/ui/badge";
import { formatCount } from "~/lib/count";

type WaitingPillProps = React.ComponentProps<"span"> & {
  count: number;
  label: string;
};

export function WaitingPill({ count, label, ...props }: WaitingPillProps) {
  return (
    <Badge
      variant="unread"
      role="img"
      aria-label={label}
      title={label}
      {...props}
    >
      {` ${formatCount(count)}`}
    </Badge>
  );
}
