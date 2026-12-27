import {
  Check,
  LoaderCircle,
  type LucideIcon,
  MessageSquare,
  Minus,
  X,
} from "lucide-react";

import type { OccurrenceMark as Mark } from "~/lib/occurrence-words";

type OccurrenceMarkProps = { mark: Mark; label?: string | undefined };

const LOOKS = {
  done: { icon: Check, className: "text-success" },
  failed: { icon: X, className: "text-destructive" },
  asks: { icon: MessageSquare, className: "text-warning" },
  passed: { icon: Minus, className: "text-muted-foreground" },
  working: {
    icon: LoaderCircle,
    className:
      "animate-spin text-muted-foreground motion-reduce:animate-pulse!",
  },
} as const satisfies Record<Mark, { icon: LucideIcon; className: string }>;

export function OccurrenceMark({ mark, label }: OccurrenceMarkProps) {
  const { icon: Icon, className } = LOOKS[mark];
  return (
    <span className="flex size-3.5 shrink-0" title={label}>
      <Icon aria-hidden="true" className={`size-3.5 ${className}`} />
      {label !== undefined && <span className="sr-only">{label}</span>}
    </span>
  );
}
